import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import "./App.css";

function App() {
  const [status, setStatus] = useState("Connecting to Rust…");

  useEffect(() => {
    if (!isTauri()) {
      setStatus("Browser preview");
      return;
    }

    void invoke<string>("desktop_version").then(
      (version) => setStatus(`Rust backend connected · v${version}`),
      () => setStatus("Rust backend connection failed"),
    );
  }, []);

  return (
    <main>
      <h1>Irio Windows</h1>
      <p role="status">{status}</p>
    </main>
  );
}

export default App;
