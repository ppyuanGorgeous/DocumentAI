"use client";

import { useState } from "react";
import Library from "./library";
import WorkspaceShell from "./workspace-shell";

export default function Workspace() {
  const [selected, setSelected] = useState<string[]>([]);
  return <WorkspaceShell library={<Library selected={selected} onSelect={setSelected} />} />;
}
