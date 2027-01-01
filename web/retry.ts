/**
 * デプロイ直後は、新しいファイルが行き渡る前に新しいページが届き、プログラムを読み込めないことがある。
 * そのときは、少し待ってページを読み直す。読み直しは5回まで（合計約1分）。
 * ほかのファイルが読めなくても動くよう、何もimportせず、各ページで本体より先に読み込む。
 */
let failed = false;
addEventListener("error", (e) => {
  if (!(e.target instanceof HTMLScriptElement) || e.target.type !== "module") return;
  failed = true;
  try {
    const count = Number(sessionStorage.getItem("retry")), wait = [2, 4, 8, 16, 30][count];
    if (!wait) return;
    sessionStorage.setItem("retry", String(count + 1));
    setTimeout(() => location.reload(), wait * 1000);
  } catch { /* 回数を覚えられないときは、読み直し続けないよう何もしない */ }
}, true);

addEventListener("load", () => {
  // 読み込めたら、次に備えて回数を戻す
  try { if (!failed) sessionStorage.removeItem("retry"); } catch { /* 同上 */ }
});
