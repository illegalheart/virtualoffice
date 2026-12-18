# 開発・リリース方針

- Cloudflare、通常サーバー、Windows、Docker の機能を同時に維持する。画面と業務ロジックは workers/build.py が使う共通ソースに一度だけ実装する。team/server.cjs と生成済み dist は機能開発の対象外。
- 環境に依存する接続、タイマー、ストレージ、設定はアダプターで吸収する。新しい Cloudflare API や画像キーを追加したら server/server.cjs と画像配布、テストも更新する。環境固有の表示は区別する。
- リポジトリ直下から以下を実行する。dummy はローカル検証用。生成した dummy の metadata を本番へ送らない。

```sh
python workers/build.py dummy nomig
node workers/test-local.mjs
npm ci --prefix server --omit=dev --ignore-scripts
npm run build --prefix server
npm test --prefix server
```

- Docker 利用時は `docker build --target check .` と Compose 起動も確認する。未検証の環境を記録する。ZIP は server/package.py の許可リストから生成する。
- DB、パスワード、秘密鍵、OAuth 設定値、個人データ、生成物をコミットしない。データ移行や本番切り替えは通常のビルドと分けて扱う。
