import "../styles/fonts.css";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { render } from "solid-js/web";

render(() => <main>Settings</main>, document.getElementById("root")!);
void getCurrentWindow().show();
