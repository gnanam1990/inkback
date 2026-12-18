import { Socket } from "node:net";

/** The usual raw-print port of network receipt printers (often called JetDirect or "9100"). */
export const RAW_PRINT_PORT = 9100;
const DEFAULT_TIMEOUT_MS = 10_000;

export interface TcpOptions {
  host: string;
  port?: number;
  timeoutMs?: number;
}

/** Parse "host" or "host:port" into options. */
export function parseTcpTarget(target: string): TcpOptions {
  const match = /^([^:\s]+)(?::(\d+))?$/.exec(target.trim());
  if (!match) throw new Error(`Bad printer address "${target}". Use host or host:port.`);
  return { host: match[1], port: match[2] ? Number(match[2]) : RAW_PRINT_PORT };
}

/** Throws unless the port is a whole number from 1 to 65535. */
export function assertPort(port: number | undefined): void {
  if (port === undefined || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Bad printer port ${port}. Use 1-65535.`);
  }
}

/** Send ESC/POS bytes to a network printer's raw port and wait until the socket has flushed them. */
export function sendTcp(bytes: Uint8Array, options: TcpOptions): Promise<void> {
  const port = options.port ?? RAW_PRINT_PORT;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!options.host) return Promise.reject(new Error("A printer host is required."));
  try {
    assertPort(port);
  } catch (error) {
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    const fail = (error: Error) => {
      socket.destroy();
      reject(new Error(`Could not send to the printer at ${options.host}:${port}: ${error.message}`));
    };
    socket.setTimeout(timeoutMs, () => fail(new Error(`no answer in ${timeoutMs} ms`)));
    socket.once("error", fail);
    socket.connect(port, options.host, () => {
      socket.end(Buffer.from(bytes), (error?: Error | null) => {
        if (error) return fail(error);
        socket.destroy();
        resolve();
      });
    });
  });
}
