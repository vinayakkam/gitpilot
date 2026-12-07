import { fileLook } from "./fileIcon";

describe("fileLook", () => {
  it("knows a file by its whole name before its extension", () => {
    expect(fileLook("package.json").label).toBe("npm manifest");
    expect(fileLook("other.json").label).toBe("JSON");
    expect(fileLook("Cargo.lock").label).toBe("Lockfile");
    expect(fileLook("Dockerfile").label).toBe("Dockerfile");
  });

  it("recognises the variants people actually have", () => {
    expect(fileLook(".env").label).toBe("Environment file");
    expect(fileLook(".env.local").label).toBe("Environment file");
    expect(fileLook("README.md").label).toBe("Readme");
    expect(fileLook("notes.md").label).toBe("Markdown");
  });

  it("colours by family, so one hue can't mean two things", () => {
    expect(fileLook("main.rs").tone).toBe("code");
    expect(fileLook("site.css").tone).toBe("style");
    expect(fileLook("logo.png").tone).toBe("image");
    expect(fileLook("data.csv").tone).toBe("data");
    expect(fileLook("build.tar.gz").tone).toBe("archive");
  });

  it("falls back to a plain file rather than guessing", () => {
    expect(fileLook("LICENSE-ish").tone).toBe("plain");
    expect(fileLook("noextension").tone).toBe("plain");
    expect(fileLook(".hidden").tone).toBe("plain");
  });
});
