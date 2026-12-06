/**
 * The "Install" button in the lobby. Chrome, Edge and Android browsers announce that the game
 * can be installed as an app with a `beforeinstallprompt` event; we keep it and show the
 * button, and pressing it opens the browser's own install dialog. Safari has no such event:
 * there you install with Share, then Add to Home Screen, so the button stays hidden.
 */

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

function isInstallPrompt(event: Event): event is InstallPrompt {
  return "prompt" in event && typeof event.prompt === "function";
}

export function setUpInstall(button: HTMLButtonElement): void {
  let pending: InstallPrompt | null = null;
  button.hidden = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    if (!isInstallPrompt(event)) return;
    // Keep the browser's mini bar from popping up mid-game; the lobby button offers it instead.
    event.preventDefault();
    pending = event;
    button.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    pending = null;
    button.hidden = true;
  });
  button.addEventListener("click", () => {
    const prompt = pending;
    if (!prompt) return;
    pending = null;
    button.hidden = true;
    void prompt.prompt();
  });
}
