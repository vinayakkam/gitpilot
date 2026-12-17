import { isDocument, viewerName } from "./documents";

test("documents and pictures open in their own app, code and programs don't", () => {
  expect(isDocument("docs/Guide.PDF")).toBe(true);
  expect(isDocument("a/logo.png")).toBe(true);
  for (const p of ["run.sh", "setup.exe", "main.rs", ".pdf", "pdf", "notes.pdf.txt"]) expect(isDocument(p)).toBe(false);
  expect(viewerName("x.pdf")).toBe("PDF reader");
  expect(viewerName("x.jpg")).toBe("image viewer");
});
