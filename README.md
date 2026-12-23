# 通りすがりフォント

サイトを訪れた人が1文字ずつ書いた字でできていく、日本語フォントのサイトです。

## 手元で動かす

Node.js 22.19以上が必要です。

```sh
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

- サイト: http://localhost:8787
- 管理画面: http://localhost:8787/admin

`web/index.html` をファイルとして直接開いても、デザインや文字一覧は読み込まれません。必ず上のアドレスから開いてください。

手元では日次処理が自動で動きません。次の順に実行します。締め切りの対象は「今日の0時より前の投稿」です。

```sh
curl "http://localhost:8787/__scheduled?cron=0+15+*+*+*"
BUILD_TOKEN=local API_ORIGIN=http://localhost:8787 LOCAL_OUT=local-releases npm run release
```

`npm test` で自動テスト、`npm run check` で型の検査ができます。

## デプロイ

用意するもの: Cloudflareのアカウント、GitHub CLI（`gh`）、`site.config.json` に書いたドメイン。

### 1. ドメインをCloudflareに登録する

Cloudflareの管理画面で `iodoform.net` を追加し、ドメインを取得した会社の画面で、ネームサーバーをCloudflareが示すものに変えます。状態が「アクティブ」になってから次へ進みます。サブドメインのDNSレコードは、デプロイ時に自動で作られます。

### 2. GitHubにリポジトリを作る

```sh
npm install
git init -b main && git add . && git commit -m "最初の版"
gh auth login
gh repo create iodoform/toorisugari-font --public --source . --push
```

リポジトリの設定で「Release immutability」は有効にしないでください。荒らしの字を除いた版への差し替えができなくなります。

### 3. データベースとファイル置き場を作る

R2は、無料枠だけを使う場合も、先に管理画面での有効化（支払い方法の登録）を求められることがあります。

```sh
npm run build
npx wrangler login
npx wrangler d1 create toorisugari-font
npx wrangler r2 bucket create toorisugari-font
```

`d1 create` が表示する `database_id` を、`site.config.json` の `cloudflare.databaseId` に入れます。設定ファイルに自動で書き足すか聞かれたら、断ってください。

### 4. 管理画面のログインを設定する

CloudflareのZero Trustの画面で、Accessの「セルフホスト」アプリケーションを作ります。

- 対象: `toorisugarifont.iodoform.net/admin` と `toorisugarifont.iodoform.net/api/admin` の2つ
- ポリシー: 許可（Allow）、自分のメールアドレスだけ

次の2つを `site.config.json` に入れます。

- `accessTeamDomain`: チームドメイン（例: `example.cloudflareaccess.com`）
- `accessAud`: アプリケーションの「対象ユーザー（AUD）タグ」

この設定がない間、管理画面のAPIは誰からの操作も受け付けません。

### 5. デプロイする

```sh
npm run deploy
```

### 6. 2つのトークンを登録する

**日次処理の合言葉** — `openssl rand -hex 32` で作った同じ値を、両方に入れます。

```sh
npx wrangler secret put BUILD_TOKEN
gh secret set BUILD_TOKEN
```

**GitHub Actionsを起動するトークン** — GitHubの Settings → Developer settings → Fine-grained tokens で作ります。対象は `toorisugari-font` だけ、権限は「Actions: Read and write」だけにします。

```sh
npx wrangler secret put GITHUB_TOKEN
```

このトークンには有効期限があります。切れると日次の公開が止まるので、期限の前に作り直してください。

### 7. 設定を保存する

```sh
git add site.config.json && git commit -m "Cloudflareの設定" && git push
```

### 確認

1. サイトを開き、1文字書いて送信する
2. `/admin` を開き、ログインを求められることを確かめる。ログイン後、その文字の投稿履歴が見える
3. 翌日0時過ぎに、GitHubのActionsが動いてReleasesにフォントが公開される

## 本番のドメインに切り替える

1. テストのデータを消す: `npm run reset`（投稿・履歴・リリースがすべて消えます）
2. `site.config.json` の `domain` を本番のドメインに変える（変更はこの1か所だけ）
3. Accessのアプリケーションの対象を、本番のドメインに変える
4. `npm run deploy` を実行し、変更をGitHubにpushする

以前のドメインを指すQRコードは使えなくなります。使い続けるなら、Cloudflareで転送を設定してください。

## 設定（site.config.json）

| 項目 | 意味 |
| --- | --- |
| `domain` | サイトのドメイン |
| `strokeWidth` | 線の太さ（マスの1辺を1000とした値） |
| `limits.sessionPostsPerMinute` | 1セッションで1分にこの数を超えて投稿するとBAN |
| `limits.ipPostsPerMinute` | 1つのIPで1分にこの数を超えて投稿するとBAN |
| `limits.banHours` | BANの長さ |
| `limits.ipRetentionDays` | IPアドレスを残す日数。変えたら各ページ下部の説明文も直す |
| `limits.browserKeepHours` | 自分の字をブラウザに残す時間 |

`strokeWidth` を変えると、次に作るフォントから全文字の太さが変わります。

対象の文字と単語例は `data/characters.json` にあります。

## 筐体からの投稿

管理画面でAPIキーを発行し、次のように送ります。CC0への同意は、筐体の画面でも必ず確認してください。

```
POST /api/submissions
Authorization: Bearer <APIキー>
Content-Type: application/json

{ "character": "あ", "strokes": [[[120, 80], [124, 82]], [[200, 60], [201, 75]]], "cc0Agreed": true }
```

- 座標はマスを1000×1000とした整数で、左上が原点です。
- 「y」のように上下にはみ出す文字では、縦の範囲が広がります。`/characters.json` の `top` と `bottom` がその量で、縦の座標は `-top` から `1000 + bottom` までです。
- 線は300本、点は合計6,000個までです。
- 応答の `downloadUrl` をQRコードにして表示します。

## 仕組み

- `src/shared` — 線の輪郭化とフォントの書き出し。ブラウザと日次処理が同じコードを使う
- `src/worker` — API、日次の締め切り、管理機能（Cloudflare Workers）
- `web` — サイトの画面
- `scripts/release.ts` — GitHub Actionsで動く、フォントの組み立てと公開

## ライセンス

- 投稿された字と、できあがったフォント: CC0 1.0 Universal
- 見本に使っているNoto Serif JP: SIL Open Font License 1.1
