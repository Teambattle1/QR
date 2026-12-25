// KOPI af GEAR's src/lib/nfc.ts — ret i GEAR og byg igen: npx esbuild ../gear/src/lib/nfc.ts --format=esm --charset=utf8
const Ndef = () => window.NDEFReader;
function nfcSupport() {
  if (!Ndef()) return "no";
  return window.self === window.top ? "yes" : "frame";
}
const text = (r) => r.data ? new TextDecoder(r.encoding || "utf-8").decode(r.data) : "";
async function readNfc(onTag, signal) {
  const reader = new (Ndef())();
  reader.onreading = (e) => onTag(e.message.records.map(text).find(Boolean) ?? "");
  reader.onreadingerror = () => onTag("");
  await reader.scan({ signal });
}
async function writeNfc(url, overwrite, signal) {
  await new (Ndef())().write({ records: [{ recordType: "url", data: url }] }, { overwrite, signal });
}
const nfcAllowed = async () => (await navigator.permissions?.query({ name: "nfc" }).catch(() => null))?.state === "granted";
export {
  nfcAllowed,
  nfcSupport,
  readNfc,
  writeNfc
};
