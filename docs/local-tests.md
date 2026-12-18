# push 前のローカルテスト

クローンごとにリポジトリのルートで `node scripts/check-public-data.mjs install` を実行します。`git config --get core.hooksPath` が `.githooks` なら有効です。独自のフックを使う場合は [Git フックの設定](public-data-check.md)も確認してください。

## 実行環境

- Git、Node.js 24、pnpm（バージョンは [package.json](../package.json)）、PowerShell 7.4 以降の `pwsh` を PATH に置きます。
- Python 3.13 と uv を用意します。uv は PATH または `.local/tools` から実行できます。必要に応じて `UV_PYTHON` に Python の実行ファイルを指定します。
- PostgreSQL 17 の `initdb` と `pg_ctl` を用意します。`PIPO_PG_BIN` に指定したディレクトリ、`.local/tools/postgres/bin`、PATH の順に参照します。OS の一般ユーザーで実行してください。常駐の DB サービスは不要です。
- `snapshot` を使える Bicep CLI を用意します。`BICEP_CLI` に実行ファイルを指定できます。未指定時はホームディレクトリの `.azd/bin`、`.azure/bin`、PATH の順に探します。

## 実行内容

`pnpm verify` で [push 前と同じテスト](../scripts/verify.mjs)を開始できます。依存関係はロックファイルに従って同期します。初回はパッケージのダウンロードが必要です。

| 対象 | ローカルで行う検証 |
| --- | --- |
| API | Ruff、Pyright、PostgreSQL 17 を使う統合テストを含む pytest |
| Web とモバイル | OpenAPI 生成型の照合、lint、型チェック、モバイルの Jest |
| Azure 配備資材 | 設定の検証、プロバイダー登録処理の模擬テスト、Bicep の各配備段階のスナップショット |
| 公開情報 | 一時 Git リポジトリを使った機微情報チェックと push 可否のテスト |

[DB テスト](../scripts/test-api-local.mjs)は実行ごとに専用クラスタを作り、ループバック上の空きポートで起動します。接続先はテスト専用の値で上書きし、終了時にクラスタを停止して一時ファイルを削除します。Azure への接続や実環境の資格情報は不要です。

## push とマージ

通常の `git push` では最初に機微情報を検査します。送信する更新があれば、追跡ファイルが送信対象と一致することをテストの前後で確認します。差分がある場合は、送信したい変更をコミットするか、別の作業を退避してから再実行してください。検査・テストの失敗やツール不足で push は中断します。参照の削除だけの場合は機微情報の検査のみ実行します。

ローカルフックが無効なクローンや GitHub の画面からの変更には、このテストは適用されません。GitHub の必須チェックは [Public data check](../.github/workflows/public-data.yml) です。Docker Compose によるビルド、スモークテスト、Web の個別入れ替えを含む [pi-po CI](../.github/workflows/ci.yml) は Actions の「Run workflow」から必要に応じて実行します。
