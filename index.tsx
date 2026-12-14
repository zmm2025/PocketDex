import { createRoot } from "react-dom/client";
import { lazy, Suspense, useState } from "react";
import "@fontsource-variable/nunito-sans/index.css";
import "./src/index.css";
import App, { type Props } from "./src/App";
const key = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const Account = lazy(() => import("./src/Account"));
function Root() {
  const [session, setSession] = useState<Props>({ owner: "guest" });
  return (
    <>
      <App key={session.owner} {...session} />
      {key && (
        <Suspense fallback={null}>
          <Account publishableKey={key} onChange={setSession} />
        </Suspense>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Root />);
