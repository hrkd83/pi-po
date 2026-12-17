# 4. DBを移行し、APIとWebを起動する

1. PostgreSQLにpi-po用のDBを用意し、スキーマ移行用とAPI・ワーカー実行用のロールを分けます。APIとワーカーはDB専用の資格情報で接続します。接続URIはサーバーのFQDNを使い、`sslmode=verify-full` を指定します。
2. `runtime.bicep` にAPIイメージのダイジェスト、DBの接続URI、`deployApi=false`、`deployWorker=false` を指定して移行ジョブを作成します。ジョブを手動で起動し、`python -m pocket.migrate` の成功とスキーマ版を確認します。実行用ロールに必要なテーブル権限を付与します。
3. `publicHostname=<host>`、テナントID、EntraアプリのクライアントID、選択した認証方式の資格情報、発信権限を持つユーザーのオブジェクトIDを設定します。SCIM用の専用Bearerを `scimToken`、iOSの署名済みアプリ識別子を `iosAppIds` に設定します。`deployApi=true`、`deployWorker=true` で配備します。APIとワーカーは別のContainer Appで、移行ジョブと同じAPIイメージを使います。
4. `frontend.bicep` にゲートウェイと両Webのダイジェストを指定し、`/setup/` が社員登録Web、`/admin/` が管理Webに接続することを確認します。`/health/ready` でAPIとDBの疎通を、`/api/entra/start` で対象テナントへの転送を確認します。
5. iPhoneの `EXPO_PUBLIC_API_URL` に `https://<host>`、`POCKET_RP_DOMAIN` に `<host>` を指定し、Associated Domainsと署名設定を合わせて `apps/mobile` をビルド・配布します。`https://<host>/.well-known/apple-app-site-association` の `webcredentials.apps` と署名済みアプリの識別子が一致することを確認します。[モバイルの設定](../../apps/mobile/app.config.ts)

iPhoneへのPushを有効にする場合は、Apple発行のAPNs署名鍵をワーカーに設定します。端末での配信確認と、Entraへの接続を遮断してDBを再接続した後も登録済みユーザーがパスキーでログインし発信・閲覧できるかの確認は、初回登録が完了してから行います。[受け入れ確認](../prototype-acceptance.md)

[前の章](03-entra.md) · [目次](README.md) · [次の章](05-provisioning.md)
