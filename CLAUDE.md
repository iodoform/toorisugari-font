# 通りすがりフォント

サイトを訪れた人が1文字ずつ手書きした字を集め、1つの日本語フォントに育てるWebサービス。
**https://toorisugarifont.iodoform.net で本番稼働中。** 実際の投稿が入っている。

- これからやる仕事と、調査済みの内容: `docs/HANDOFF.md`（作業の前に必ず読む）
- 仕様: `docs/SPEC.md`（仕様を変えたら、同じ変更の中で更新する）
- 構築とデプロイの手順: `README.md`

## 必ず守ること

- **`npm run reset` を実行しない。** 本番の投稿・履歴・リリースがすべて消える。手元だけを消すなら `npx tsx scripts/reset.ts --local`。
- 本番に影響する操作は、内容を説明して了承を得てから行う: `npm run deploy`、`git push`、`wrangler ... --remote`、`wrangler secret`、リリースの作成・削除。
- 動作確認のために本番へ投稿しない。投稿はすぐ全員に見え、CC0で公開される。必ず手元のサーバーで試す。
- リポジトリは公開。トークン、APIキー、`.dev.vars`、個人情報をコミットしない。
- `migrations/0001_init.sql` は本番に適用済みなので書き換えない。表を変えるときは `0002_...sql` を足す。
- `wrangler.json`、`dist/`、`src/generated/` は `npm run build` が作る。直接編集しない。

## コマンド（WindowsのPowerShell、Node.js 22.19以上）

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars   # 初回だけ。手元の管理画面とAPIに必要
npm run dev      # http://localhost:8787 （管理画面は /admin）
npm run check    # ビルドと型検査
npm test         # 自動テスト
```

`web/*.html` をファイルとして直接開いても動かない。必ず `npm run dev` で見る。

手元で日次処理を試す（対象は「今日の0時より前の投稿」なので、必要なら手元のDBの `created_at` を過去にずらす）:

```powershell
curl.exe "http://localhost:8787/__scheduled?cron=0+15+*+*+*"
$env:BUILD_TOKEN="local"; $env:API_ORIGIN="http://localhost:8787"; $env:LOCAL_OUT="local-releases"
npm run release
Remove-Item Env:BUILD_TOKEN, Env:API_ORIGIN, Env:LOCAL_OUT
```

`API_ORIGIN` を付けずに `npm run release` を実行すると本番につながる。

## 構成

| 場所 | 役割 |
| --- | --- |
| `src/shared/` | 線の輪郭化（`outline.ts`）、TTFの読み書き（`font.ts`）、型と投稿の検査（`types.ts`）。ブラウザ・Worker・日次処理で共用 |
| `src/worker/` | API、日次の締め切り、管理機能（Cloudflare Workers + D1 + R2） |
| `web/` | 画面。フレームワークなしのTypeScriptとHTML |
| `scripts/release.ts` | GitHub Actionsで動く、フォントの組み立てと公開 |
| `data/characters.json` | 対象文字（2,546字）、単語例、文字コード、書く欄の広がり |
| `site.config.json` | ドメイン、線の太さ、BANの基準など。ドメインはここにだけ書く |

## 設計の前提

- 保存するのは線の座標（ストローク）。輪郭やフォントは、そこから毎回作る。
- Cloudflareの無料枠で動かす。Workerで使えるCPU時間は1回10ミリ秒なので、**Workerで輪郭化やフォント生成をしない**。大きなJSONは解釈せず文字列のままつなぐ（`waitingGlyphs` を参照）。
- `src/shared/outline.ts` と `font.ts` は、ブラウザとGitHub Actionsの両方が使う。変えたら**デプロイとpushの両方**が必要。片方だけだと字の見た目がずれる。
- GitHub Actionsは `main` ブランチを使う（`src/worker/release.ts` に直書き）。
- フォントのファイルと投稿データは、Gitにコミットしない。

## 画面の方針

- 情報量を抑えた簡素なサイトにする。頼まれていない注記や説明を足さない。
- 文字はすべてNoto Serif JP ExtraLight（200）。登録済みの字だけ、投稿された字で出す。
- `web/index.html` の説明文は本人が書いたもの。頼まれない限り変えない。

## 利用者（開発者本人）とのやり取り

- 日本語で話す。サーバーまわりは詳しくないので、専門用語は短く補い、手順はそのまま貼れるコマンドで示す。
- 仕様の判断が要るときは、案とおすすめを添えて先に聞く。
