# ドットオフィス

Cloudflare Workers、通常の Node.js サーバー、Windows、Docker で共通の画面と業務処理を使います。

|環境|起動・運用|
|---|---|
|Cloudflare Workers|[ビルドと配信](workers/README.md) ・ [本番](https://virtualoffice.kantagames.workers.dev/)|
|Windows / Linux / Docker|[通常版の起動とバックアップ](server/README.md)|
|管理・認証|[運用ガイド](workers/OPERATIONS.md)|

## 開発

- 画面のベースは team の HTML、JS、CSS です。workers/build.py が共通の追加機能と画像を組み込みます。workers/worker/main.js が認証、アクセス制御、API、SQL、リアルタイム同期の共通実装です。
- Cloudflare は Durable Objects と KV を使います。通常版は server/server.cjs が同じ処理に SQLite、タイマー、WebSocket、ローカルファイルを提供します。Docker と Windows はこの通常版を使います。
- 最初の team/server.cjs は旧版の保管用です。最新の Windows 版はリポジトリ直下の start.cmd を使います。旧データを自動更新する処理はありません。
- 両環境の確認手順は [開発ルール](AGENTS.md) にあります。リリース先ごとに DB、共有パスワード、認証アプリ設定を分離します。
