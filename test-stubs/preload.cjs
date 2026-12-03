// Test-only (Node 21): rpc-websockets, a @solana/web3.js dependency, require()s an ESM-only copy of uuid, which Node 21 cannot load.
// Hand it a tiny stand-in for that one require; nothing else changes. No test opens a socket.
const Module = require("node:module");
const { randomUUID } = require("node:crypto");
const orig = Module.prototype.require;
Module.prototype.require = function (id) {
  if (id === "uuid" && /rpc-websockets/.test(this.filename || "")) return { v1: randomUUID, v4: randomUUID };
  return orig.apply(this, arguments);
};
