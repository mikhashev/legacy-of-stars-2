/**
 * Root component: routes between the title, the 1977 opening and the main screen, purely
 * off `store.state.phase` (store.ts owns the transitions).
 */
import { Store, useStore } from "./store";
import { LoadingScreen } from "./ui/LoadingScreen";
import { MainScreen } from "./ui/MainScreen";
import { OpeningScene } from "./ui/OpeningScene";
import { StartScreen } from "./ui/StartScreen";

export function App({ store }: { store: Store }) {
  const state = useStore(store);

  if (state.phase === "boot") {
    return <LoadingScreen progress={state.bootProgress} error={state.bootError} />;
  }
  if (state.phase === "opening" && state.view) {
    return <OpeningScene view={state.view} store={store} />;
  }
  if (state.phase === "main" && state.view) {
    return <MainScreen view={state.view} store={store} />;
  }
  return <StartScreen store={store} />;
}
