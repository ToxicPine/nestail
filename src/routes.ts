import { z } from "zod";
import { err, ok, type Result } from "./result.ts";

const INTERNAL_PREFIXES = [
  "__scramjet",
  "__scramjet-sw.js",
  "__baremux",
  "__route-proxy",
  "__transport",
  "__health",
];

const PortSchema = z
  .string()
  .regex(/^[1-9]\d{0,4}$/)
  .refine((value) => Number(value) <= 65535)
  .brand<"Port">();

export type Port = z.infer<typeof PortSchema>;

type RouteError = {
  status: 400 | 404;
  message: string;
};

export function parseRoutePort(id: string): Result<Port, RouteError> {
  if (INTERNAL_PREFIXES.includes(id)) {
    return err({ status: 404, message: "Internal route." });
  }

  const port = PortSchema.safeParse(id);
  if (!port.success) {
    return err({
      status: 400,
      message: "Route id must be a port from 1 to 65535.",
    });
  }
  return ok(port.data);
}

export function targetOriginForPort(port: Port): URL {
  return new URL(`http://localhost:${port}`);
}

export function isAllowedTransportTarget(remote: URL, port: Port): boolean {
  const target = targetOriginForPort(port);
  return (
    (remote.protocol === "http:" || remote.protocol === "ws:") &&
    remote.hostname === target.hostname &&
    remote.port === target.port
  );
}
