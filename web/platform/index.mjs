import { browserPlatform } from "./browser.mjs";
import { androidPlatform } from "./android.mjs";
export const platform =
  location.origin === "https://appassets.androidplatform.net"
    ? androidPlatform()
    : browserPlatform();
