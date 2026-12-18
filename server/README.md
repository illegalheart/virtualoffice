# ドットオフィス 通常サーバー・Windows版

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
