import fs from "node:fs";
import path from "node:path";

import { HOST_FAILURE } from "./native-endpoint.ts";
import { startNativeBroker } from "./native-broker.ts";

// The immutable launch entry supplies the already-installed private rendezvous directory.
const directory = process.env.NEWTON_NATIVE_DIRECTORY;
if (!directory || !path.isAbsolute(directory)) throw new Error("native_installation_missing");
try { await startNativeBroker(directory, process.stdin, process.stdout); } catch (error) {
  // Chrome keeps nothing of what a helper says as it dies, so it is left where a server asked for this browser finds it.
  const { message, code } = error as NodeJS.ErrnoException;
  const why = /^[a-z_]{1,80}$/u.test(message) ? message : code ?? "unknown";
  if (why !== "connection_lost") try { fs.writeFileSync(path.join(directory, HOST_FAILURE), JSON.stringify({ at: Date.now(), why }), { mode: 0o600 }); } catch { /* told on stderr alone */ }
  throw error;
}
