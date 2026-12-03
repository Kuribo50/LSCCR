import { describe, expect, it } from "vitest";
import { textoVersion } from "../version";

describe("textoVersion", () => {
  it("muestra número y commit", () => {
    expect(textoVersion("0.3.0", "8813dae")).toBe("Versión 0.3.0 · 8813dae");
  });
  it("sin commit muestra solo el número", () => {
    expect(textoVersion("0.3.0", "")).toBe("Versión 0.3.0");
  });
  it("sin número no muestra nada", () => {
    expect(textoVersion("", "8813dae")).toBe("");
  });
});
