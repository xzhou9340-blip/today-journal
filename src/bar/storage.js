import fs from "node:fs";
import path from "node:path";

// 存储层接口：{ load(): state|null, save(state): void }
// 接现有存储层时实现同样两个方法即可（例如换成 Redis/Postgres）。

export class MemoryStore {
  #state = null;
  load() {
    return this.#state;
  }
  save(state) {
    this.#state = state;
  }
}

export class JsonFileStore {
  constructor(filePath) {
    this.filePath = filePath;
  }
  load() {
    try {
      return JSON.parse(fs.readFileSync(this.filePath, "utf8"));
    } catch {
      return null;
    }
  }
  save(state) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = this.filePath + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, this.filePath);
  }
}
