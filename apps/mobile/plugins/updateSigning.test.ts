import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

import appConfig from "../app.config.ts";
import { updateSigning } from "./updateSigning.ts";

describe("updateSigning", () => {
  const project = () => mkdtempSync(join(tmpdir(), "wave-app-"));

  test("Wave's Expo config selects a current update signing certificate", () => {
    const projectRoot = join(import.meta.dirname, "..");
    const { updates } = appConfig({
      projectRoot,
      config: {},
      staticConfigPath: null,
      packageJsonPath: join(projectRoot, "package.json"),
    });
    assert.equal(updates?.codeSigningCertificate, "./certs/certificate.pem");
    assert.deepEqual(updates.codeSigningMetadata, { keyid: "main", alg: "rsa-v1_5-sha256" });
    const certificate = new X509Certificate(
      readFileSync(join(projectRoot, updates.codeSigningCertificate)),
    );
    assert.equal(certificate.publicKey.asymmetricKeyType, "rsa");
    const now = Date.now();
    assert.ok(certificate.validFromDate.getTime() <= now, "Update certificate isn't valid yet");
    assert.ok(now < certificate.validToDate.getTime(), "Update certificate has expired");
  });

  test("a build with no certificate in the repo isn't configured for signing", () => {
    assert.deepEqual(updateSigning(project()), {});
  });

  test("a build with the certificate expects updates signed by CI's key", () => {
    const root = project();
    mkdirSync(join(root, "certs"));
    writeFileSync(join(root, "certs/certificate.pem"), "certificate");
    assert.deepEqual(updateSigning(root), {
      codeSigningCertificate: "./certs/certificate.pem",
      codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
    });
  });
});
