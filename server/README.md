# ドットオフィス 通常サーバー・Windows版

Cloudflareなしで生成AIチャットを利用できます。標準OFFです。[生成AIの設定手順](../workers/OPERATIONS.md#生成aiチャット)に沿って管理画面でAPIキーを登録するか、サーバー側でOllamaを指定してください。

## ZIP で試す

1. Node.js 22.20 以降の対応する LTS 版を用意し、ZIP を書き込み可能な専用フォルダに展開します。
2. Windows は直下の start.cmd を起動します。Linux は展開先で `node server/server.cjs` を実行します。ZIP には WebSocket 用の ws が同梱されています。
3. この PC で http://localhost:5186 を開きます。初回に作られる `server/data/initial.json` の gate が共有パスワード、setup が最初のマスター登録コードです。このファイルの閲覧権限を管理者に限定してください。社員に渡すのは共有パスワードと発行した招待コードです。
4. 終了は Ctrl+C です。アップデート時は停止してから server/data 全体を保全し、新版の同じ場所に引き継ぎます。DB と初期設定を配布 ZIP や Git に含めないでください。

## 運用

- 初回は新しいオフィスです。Cloudflare のデータやログイン情報は自動で移りません。管理画面の暗号化バックアップは同一オフィス用で、別 DB には復元できません。通常版の完全なバックアップには停止時の DATA_DIR 全体と別管理の環境設定を保管します。復旧の際も同じ版・単一プロセスで始めます。
- DATA_DIR は永続保存先です。既定は server/data で、SQLite とリアルタイム接続を単一プロセスで管理します。複数レプリカや共有 DB への同時起動には対応していません。再起動後に在席取得などの外部トークンは再連携が必要な場合があります。
- 公開時は HTTPS リバースプロキシを前段に置き、PUBLIC_ORIGIN に公開 URL を末尾スラッシュなしで指定します。元の Host と WebSocket Upgrade を転送します。HOST の初期値は 127.0.0.1、PORT は 5186 です。直アクセスを遮断し、プロキシで X-Real-IP を必ず上書きする環境に限り TRUST_PROXY=1 が使えます。未設定時のレート制限は接続元 IP 単位です。
- 公開運用では OFFICE_GATE_PASSWORD と OFFICE_SETUP_CODE を異なる十分な長さの乱数で指定します（各16〜100文字）。共有パスワードは個人パスワードと別に管理してください。自動発行は localhost または 127.0.0.1 の HTTP 用です。
- 外部ログインには新しい公開 URL で各認証アプリのコールバックを登録し、[環境変数の一覧](../workers/OPERATIONS.md)に従って OAUTH_* を設定します。配布 ZIP では workers/OPERATIONS.md を参照してください。
- サーバー側の HTTPS、更新、監視、アクセス制御、バックアップは運用者が管理します。Cloudflare の防御機能や利用量集計は付属しません。

## 自社メール配信

[配信の流れ](mail-flow.html) をブラウザで開けます。Cloudflare 版と通常サーバー版で共通です。外部配信用の RESEND_API_KEY などは設定せず、次の手順で接続します。

1. 管理下の Linux に Node.js 22.20 以上と Postfix を用意します。固定 IP、外向き TCP 25 番、送信ホスト名の正引きと逆引き、送信ドメインの SPF・DKIM・DMARC、TLS、配送不能メールの受取先を確認します。Postfix はローカルからのみ受け付け、宛先 MX に直接配送する設定にします。外部からの中継は許可しません。
2. マスター管理 → 運用管理・セキュリティ → メール配信設定で管理下の送信元とマスターのパスワードを入力し、接続キーを発行します。キーで配信待ちの宛先・確認コードも取得できます。チャットや Git に載せず、専用ユーザーのみ読み取り可能な /etc/virtualoffice/agent.env（権限 600）に以下を設定します。送信元は画面と一致させ、URL は末尾の / を除きます。

```dotenv
OFFICE_URL=https://virtualoffice.kantagames.workers.dev
MAIL_FROM=office@example.org
OFFICE_MAIL_KEY=発行されたキー
MAIL_LEDGER=/var/lib/virtualoffice-mail/accepted.sqlite
```

3. 専用の非 root ユーザーに台帳ディレクトリの書き込み権限（所有者のみ）と /usr/sbin/sendmail の実行権限を与えます。配布物の server/mail-agent.mjs を配置して、以下を systemd などで1プロセスだけ常駐させます。Windows でアプリを動かす場合も配信処理は Linux 側で起動します。

```sh
node --env-file=/etc/virtualoffice/agent.env /opt/virtualoffice/server/mail-agent.mjs
```

4. 約30秒後に「状態を更新」し、接続中ならマスターのログイン用アドレスへテスト送信します。受付件数は Postfix が引き取った件数です。到着は受信箱と迷惑メール、Postfix のログ、mailq で確認します。
5. 各自が「自分の設定 → メール通知」で登録先と通知種別を確認します。初期オフで、未確認の宛先には8桁の確認コードを送って10分以内に入力します。新着は約5分ごとにまとめ、件数とリンクのみ通知します。

エージェントは HTTPS で最大8通ずつ取得し、引き渡し済みの識別子を2日間台帳に保持します。障害時には重複や未達の可能性があります。引き渡し前の通知は最長24時間、確認とテストは10分で期限切れです。接続解除・再発行で旧キーと配信待ちを無効化します。取得済みや Postfix 受付後のメールは取り消せません。キー漏えい時には直ちに解除してください。

## ソースからの起動

リポジトリ直下で Node.js 22.20 以上と Python 3.9 以上を使います。Windows の start.cmd はソースから起動する場合に共通ビルドと依存関係の初期導入を行います。Python の場所は PYTHON 環境変数に指定できます。

```sh
npm ci --prefix server --omit=dev --ignore-scripts
npm run build --prefix server
npm test --prefix server
npm start --prefix server
```

配布 ZIP は `python server/package.py` で作成します。出力は server/dist/virtualoffice.zip です。

## Docker Compose

リポジトリ直下で実行します。試用時はホストの 127.0.0.1 のみで待ち受けます。

```sh
docker build --target check -t virtualoffice-check .
docker compose up -d --build
docker compose exec office cat /data/initial.json
docker compose ps
docker compose down
```

初期情報の表示は試用時に管理者だけが行います。永続ボリューム office-data は停止後も保持してください。公開時は前述の HTTPS と環境変数を設定して再作成します。Compose はホスト側の環境変数を引き継ぎます。
