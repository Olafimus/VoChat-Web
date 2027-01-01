import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { ChatPage } from "./pages/ChatPage";
import { VocabPage } from "./pages/VocabPage";
import { LearnPage } from "./pages/LearnPage";
import { PathsPage } from "./pages/PathsPage";
import { CollectionsPage } from "./pages/CollectionsPage";
import { AboutPage } from "./pages/AboutPage";
import { CommunityHub } from "./pages/CommunityHub";
import { UserPage } from "./pages/UserPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ScanPage } from "./pages/ScanPage";
import { StatsPage } from "./pages/StatsPage";
import { UsagePage } from "./pages/UsagePage";
import { UnknownWordsPage } from "./pages/UnknownWordsPage";
import { HomePage } from "./pages/HomePage";
import { LangPage } from "./pages/LangPage";
import { ChatsPage } from "./pages/ChatsPage";
import { ConversationPage } from "./pages/ConversationPage";
import { AdminPage } from "./pages/AdminPage";
import { ReviewPage } from "./pages/ReviewPage";
import { NotesPage } from "./pages/NotesPage";
import { GoalsPage } from "./pages/GoalsPage";
import { GlyphsPage } from "./pages/GlyphsPage";
import { GrammarPage } from "./pages/GrammarPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { OnboardingPage } from "./pages/OnboardingPage";
import { WordPeekHost } from "./components/WordPeek";
import { useSession } from "./session";
import { HistoryPage } from "./pages/HistoryPage";
import { ONBOARDED_KEY, prefs } from "./lib/prefs";

/** Startseite; brandneue Nutzer (ohne Konto, ohne Lernsprache) werden einmalig zur Einführung geleitet. */
function Home() {
  const { user, token } = useSession();
  if (!prefs.get(ONBOARDED_KEY) && !token && user.learnLangs.length === 0) return <Navigate to="/welcome" replace />;
  return <HomePage />;
}

export function App() {
  return (
    <BrowserRouter>
      <WordPeekHost>
      <Routes>
        <Route path="welcome" element={<OnboardingPage />} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="lang/:lang?" element={<LangPage />} />
          <Route path="chat" element={<ChatsPage />} />
          <Route path="chat/assistant" element={<ChatPage />} />
          <Route path="chat/:id" element={<ConversationPage />} />
          <Route path="vocab" element={<VocabPage />} />
          <Route path="learn" element={<LearnPage />} />
          <Route path="glyphs" element={<GlyphsPage />} />
          <Route path="grammar" element={<GrammarPage />} />
          <Route path="grammar/:id" element={<GrammarPage />} />
          <Route path="grammar/trainer/:trainer" element={<GrammarPage />} />
          <Route path="paths" element={<PathsPage />} />
          <Route path="collections" element={<CollectionsPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="community" element={<CommunityHub />} />
          <Route path="users/:id" element={<UserPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="scan" element={<ScanPage />} />
          <Route path="history" element={<HistoryPage />} />
          <Route path="stats" element={<StatsPage />} />
          <Route path="usage" element={<UsagePage />} />
          <Route path="usage/unknown" element={<UnknownWordsPage />} />
          <Route path="goals" element={<GoalsPage />} />
          <Route path="notes" element={<NotesPage />} />
          <Route path="notes/:id" element={<NotesPage />} />
          <Route path="review" element={<ReviewPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      </WordPeekHost>
    </BrowserRouter>
  );
}
