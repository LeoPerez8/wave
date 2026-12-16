import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hostLoad, parseProcessTimes } from "./hostLoad.ts";

describe("parseProcessTimes", () => {
  it("reads each process's id, name and CPU seconds", () => {
    const times = parseProcessTimes("4,System,120.5\r\n900,java,33\r\nnoise\n");
    assert.deepEqual(times.get(900), { name: "java", cpuS: 33 });
    assert.equal(times.size, 2);
  });
});

describe("hostLoad", () => {
  const before = parseProcessTimes("1,qemu-system-x86_64,100\n2,java,10\n3,vmmem,5\n4,adb,1\n");

  it("counts the other processes' CPU in cores, leaving out the measured emulator and adb", () => {
    const after = parseProcessTimes(
      "1,qemu-system-x86_64,190\n2,java,40\n3,vmmem,20\n4,adb,9\n5,node,3\n",
    );
    const load = hostLoad(before, after, 10, [1]);
    assert.equal(load.cores, 4.8);
    assert.deepEqual(load.top[0], { name: "java", cores: 3 });
    assert.ok(!load.top.some((p) => p.name === "adb" || p.name === "qemu-system-x86_64"));
  });

  it("counts another emulator as load", () => {
    const after = parseProcessTimes("1,qemu-system-x86_64,200\n6,qemu-system-x86_64,20\n");
    assert.equal(hostLoad(before, after, 10, [1]).cores, 2);
  });
});
