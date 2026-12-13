import { createEffect, type JSX, onCleanup, onMount } from "solid-js";
import { render } from "solid-js/web";
import type { LoadedSkin } from "../app/skins";
import baseCss from "./base.css?raw";

const baseSheet = new CSSStyleSheet();
baseSheet.replaceSync(baseCss);

export interface StageProps {
  skin: LoadedSkin | null;
  customCss: string;
  vars: Record<string, string | undefined>;
  zoom: number;
  opacity?: number;
  view: () => JSX.Element;
  class?: string;
}

/** Renders the widget into a shadow root so skin CSS cannot reach the app around it. */
export function SkinStage(props: StageProps) {
  let host!: HTMLDivElement;
  const skinSheet = new CSSStyleSheet();
  const customSheet = new CSSStyleSheet();
  const fontSheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, fontSheet];
  onCleanup(() => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== fontSheet);
  });

  createEffect(() => skinSheet.replaceSync(props.skin?.css ?? ""));
  createEffect(() => fontSheet.replaceSync(props.skin?.fontCss ?? ""));
  createEffect(() => customSheet.replaceSync(props.customCss));

  createEffect(() => {
    for (const [key, value] of Object.entries(props.vars)) {
      if (value === undefined) host.style.removeProperty(key);
      else host.style.setProperty(key, value);
    }
  });

  onMount(() => {
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [baseSheet, skinSheet, customSheet];
    const dispose = render(props.view, root);
    onCleanup(dispose);
  });

  const w = () => props.skin?.header.width ?? 380;
  const h = () => props.skin?.header.height ?? 140;
  return (
    <div
      ref={host}
      class={props.class}
      style={{
        width: `${w()}px`,
        height: `${h()}px`,
        zoom: String(props.zoom),
        opacity: String(props.opacity ?? 1),
      }}
    />
  );
}
