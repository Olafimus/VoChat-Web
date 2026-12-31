import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LangCode, UserProfile } from "@vochat/shared";
import { t, uiLang } from "./lib/i18n";
import { api, ApiError } from "./api/client";
import { clearChats } from "./lib/chatStore";
import { disablePush } from "./lib/push";
import { openLocalKv } from "./local/kv";
import { LocalStore } from "./local/localStore";
import { SyncEngine, type SyncStatus } from "./local/syncEngine";
import { reconcile } from "./lib/reconcile";
import { createDeviceCollections, type Collections } from "./local/collections";
import { ONBOARDED_KEY, prefs } from "./lib/prefs";
import { newId } from "./lib/ids";

export type ProfilePatch = {
  name?: string;
  bio?: string;
  profilePublic?: boolean;
  showProgress?: boolean;
  allowMessages?: boolean;
  nativeLang?: LangCode;
  learnLangs?: UserProfile["learnLangs"];
};

export interface Session {
  /** Profil: lokal (ohne Konto) oder vom Server (mit Konto). */
  user: UserProfile;
  /** Gesetzt, sobald ein Konto verbunden ist. Ohne Konto bleibt die App voll nutzbar. */
  token: string | null;
  collections: Collections;
  engine: SyncEngine;
  updateProfile: (patch: ProfilePatch) => Promise<void>;
  /** Übernimmt ein vom Server geliefertes Profil (z. B. nach Avatar-Upload). */
  replaceProfile: (profile: UserProfile) => void;
  /** Verbindet ein Konto (Sync startet). Anonyme lokale Daten werden hochgeladen, fremde verworfen. */
  connect: (token: string, user: UserProfile) => Promise<void>;
  /** Trennt das Konto. Lokale Daten bleiben erhalten, außer `clearLocal` ist gesetzt. */
  disconnect: (opts?: { clearLocal?: boolean }) => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);
const TOKEN_KEY = "vochat.token";
const LOCAL_PROFILE_KEY = "vochat.localProfile";
/** Gesetzt, sobald die Muttersprache ausdrücklich gewählt wurde. */
const NATIVE_CHOSEN_KEY = "vochat.nativeChosen";

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession außerhalb der Session"); // i18n-ok
  return s;
}

export function useSyncStatus(): SyncStatus {
  const { engine } = useSession();
  const [, force] = useState(0);
  useEffect(() => engine.subscribe(() => force((n) => n + 1)), [engine]);
  return engine.getStatus();
}

function readLocalProfile(): UserProfile {
  try {
    const raw = prefs.get(LOCAL_PROFILE_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as UserProfile;
      // Neue Nutzer ohne eigene Wahl: die Muttersprache folgt der Oberflächensprache.
      const untouched = !prefs.get(ONBOARDED_KEY) && !prefs.get(NATIVE_CHOSEN_KEY) && stored.learnLangs.length === 0;
      if (!untouched || stored.nativeLang === uiLang()) return stored;
      const next: UserProfile = { ...stored, nativeLang: uiLang() };
      prefs.set(LOCAL_PROFILE_KEY, JSON.stringify(next));
      return next;
    }
  } catch {
    // beschädigt: neu anlegen
  }
  const fresh: UserProfile = {
    id: `local-${newId()}`,
    email: "",
    name: "Ich", // i18n-ok: gespeicherter Vorgabename
    bio: "",
    avatarUrl: null,
    nativeLang: uiLang(),
    learnLangs: [],
    profilePublic: true,
    showProgress: false,
    allowMessages: true,
  };
  prefs.set(LOCAL_PROFILE_KEY, JSON.stringify(fresh));
  return fresh;
}

/**
 * Lokaler Speicher und Collections des Geräts: genau einmal pro Seitenladen. Der StrictMode-
 * Doppelaufruf von Effekten darf nicht zwei Collections mit gleicher ID erzeugen.
 */
let deviceRuntime: Promise<{ store: LocalStore; collections: Collections }> | null = null;
function loadDeviceRuntime() {
  deviceRuntime ??= (async () => {
    const store = new LocalStore(openLocalKv());
    await store.load();
    return { store, collections: createDeviceCollections(store) };
  })();
  return deviceRuntime;
}

/**
 * Sitzung ohne Anmeldezwang. Das Gerät hat immer ein lokales Profil und lokale Daten.
 * Ein Konto ist optional und nur für die Synchronisation nötig.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [store, setStore] = useState<LocalStore | null>(null);
  const [collections, setCollections] = useState<Collections | null>(null);
  const [profile, setProfile] = useState<UserProfile>(() => readLocalProfile());
  const [token, setToken] = useState<string | null>(() => prefs.get(TOKEN_KEY));
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const engineRef = useRef<SyncEngine | null>(null);

  // Einmalig: lokaler Speicher laden, Collections erzeugen.
  useEffect(() => {
    let alive = true;
    void loadDeviceRuntime().then((rt) => {
      if (!alive) return;
      setCollections(rt.collections);
      setStore(rt.store);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const startEngine = useCallback(
    (s: LocalStore, t: string | null, accountId: string | null) => {
      engineRef.current?.stop();
      const e = new SyncEngine(s, t, accountId, (touched) => void loadDeviceRuntime().then((rt) => reconcile(rt.collections, touched)));
      engineRef.current = e;
      setEngine(e);
      e.start();
      return e;
    },
    [],
  );

  // Mit gespeichertem Token: Profil prüfen und Sync starten (offline mit letztem Stand).
  useEffect(() => {
    if (!store || !ready) return;
    const saved = prefs.get(TOKEN_KEY);
    if (!saved) {
      startEngine(store, null, null);
      return;
    }
    const cached = prefs.get("vochat.accountProfile");
    let started = false;
    if (cached) {
      // Mit dem gespeicherten Profil sofort loslegen: Schlechtes Netz oder ein Server-Neustart halten weder App noch Abgleich auf.
      const me = JSON.parse(cached) as UserProfile;
      if (store.owner === "local") store.setOwner(me.id);
      setProfile(me);
      setToken(saved);
      startEngine(store, saved, me.id);
      started = true;
    }
    api
      .me(saved)
      .then((me) => {
        if (store.owner === "local") store.setOwner(me.id); // Daten aus Versionen ohne Eigentümer zuordnen
        setProfile(me);
        prefs.set("vochat.accountProfile", JSON.stringify(me));
        setToken(saved);
        if (!started) startEngine(store, saved, me.id);
      })
      .catch((error) => {
        const unauthorized = error instanceof ApiError && error.status === 401;
        if (started && !unauthorized) return;
        if (unauthorized) {
          prefs.set(TOKEN_KEY, null);
          setToken(null);
        }
        startEngine(store, null, null);
      });
  }, [store, ready, startEngine]);

  const connect = useCallback(
    async (newToken: string, user: UserProfile) => {
      if (!store) return;
      prefs.set(TOKEN_KEY, newToken);
      prefs.set("vochat.accountProfile", JSON.stringify(user));
      if (store.owner !== "local" && store.owner !== user.id) {
        // Lokale Daten gehören einem anderen Konto: nicht hochladen, sondern verwerfen und neu laden.
        await store.clearAll();
        await clearChats();
        store.setOwner(user.id);
        await store.flush();
        window.location.reload();
        return;
      }
      if (store.owner === "local") {
        store.enqueueAll(); // anonym angelegte Daten zum Konto hochladen
        // Lokal gewählte Lernsprachen ins neue Konto übernehmen, falls dort noch keine stehen.
        if (user.learnLangs.length === 0 && profile.learnLangs.length > 0) {
          user = await api.updateProfile(newToken, { learnLangs: profile.learnLangs }).catch(() => user);
          prefs.set("vochat.accountProfile", JSON.stringify(user));
        }
      }
      store.setOwner(user.id);
      setToken(newToken);
      setProfile(user);
      startEngine(store, newToken, user.id);
    },
    [store, startEngine, profile.learnLangs],
  );

  const disconnect = useCallback(
    async (opts: { clearLocal?: boolean } = {}) => {
      if (!store) return;
      const old = token;
      prefs.set(TOKEN_KEY, null);
      prefs.set("vochat.accountProfile", null);
      // Erst die Mitteilungen dieses Geräts abmelden (braucht noch die Sitzung), damit niemand fremde Nachrichten sieht.
      if (old) void disablePush(old).finally(() => api.logout(old).catch(() => undefined));
      // Chats gehören zum Konto (Quelle ist der Server): beim Abmelden lokal immer löschen
      await clearChats();
      if (opts.clearLocal) {
        await store.clearAll();
        await store.flush();
        window.location.reload();
        return;
      }
      setToken(null);
      setProfile(readLocalProfile());
      startEngine(store, null, null);
    },
    [store, token, startEngine],
  );

  const updateProfile = useCallback(
    async (patch: ProfilePatch) => {
      if (patch.nativeLang && patch.nativeLang !== profile.nativeLang) prefs.set(NATIVE_CHOSEN_KEY, "1");
      if (token) {
        const next = await api.updateProfile(token, patch);
        prefs.set("vochat.accountProfile", JSON.stringify(next));
        setProfile(next);
        return;
      }
      const next = { ...profile, ...patch } as UserProfile;
      prefs.set(LOCAL_PROFILE_KEY, JSON.stringify(next));
      setProfile(next);
    },
    [token, profile],
  );

  const replaceProfile = useCallback((next: UserProfile) => {
    if (token) prefs.set("vochat.accountProfile", JSON.stringify(next));
    setProfile(next);
  }, [token]);

  const value = useMemo<Session | null>(() => {
    if (!collections || !engine) return null;
    return { user: profile, token, collections, engine, updateProfile, replaceProfile, connect, disconnect };
  }, [collections, engine, profile, token, updateProfile, replaceProfile, connect, disconnect]);

  if (!ready || !value) return <div className="center muted">{t("Lade …")}</div>;
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
