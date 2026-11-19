// crypto.randomUUID gibt es nur in sicheren Kontexten (HTTPS/localhost). Im LAN über http
// (z. B. Test auf dem Handy gegen den Pi) fehlt es – getRandomValues ist dagegen immer da.
export const newId = (): string => {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, "0")).join("");
};
