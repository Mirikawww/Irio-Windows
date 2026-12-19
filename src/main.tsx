import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { readSystemLanguage } from "./appearance";

async function start() {
  const systemLanguage = await readSystemLanguage();
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App initialSystemLanguage={systemLanguage} />
    </React.StrictMode>,
  );
}

void start();
