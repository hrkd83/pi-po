# 4. DBを移行し、APIとWebを起動する

1. PostgreSQLにpi-po用のDBを用意し、スキーマ移行用とAPI・ワーカー実行用のロールを分けます。APIとワーカーはDB専用の資格情報で接続します。接続URIはサーバーのFQDNを使い、`sslmode=verify-full` を指定します。
2. ローカルの `params.local.json` の `phase` を `migration` にして、`imageDigest` に API イメージのダイジェストを記入します。実行セッションに移行用の `POCKET_MIGRATION_DATABASE_URL` を用意して `azd up` で移行ジョブを配備します。`azd env get-value PIPO_MIGRATION_JOB_NAME` で得たジョブを Azure ポータルから1回起動し、その実行が `Succeeded` になったこととスキーマ版を確認します。実行用ロールに必要なテーブル権限を付与します。
3. `phase` を `apps` にして、両Webの `registrationImageDigest` と `webImageDigest`、`publicHostname`、`entraTenantId`、`entraClientId`、発信権限を付けるアカウントの `entraAdminObjectIds`、署名済みの `iosAppIds` を記入します。実行セッションに `POCKET_DATABASE_URL`、第3章で選んだ `POCKET_ENTRA_CLIENT_PEM` または `POCKET_ENTRA_CLIENT_SECRET`、SCIMを使う場合は `POCKET_SCIM_TOKEN` を用意します。移行用の接続URIも維持します。`azd up` でアプリを配備します。APIとワーカーは別の Container App で、移行ジョブと同じイメージを使います。
4. ゲートウェイから `/setup/` と `/admin/` で各Web、`/health/ready` でAPIとDB、`/api/entra/start` で対象テナントへの転送を確認します。
5. iPhoneの `EXPO_PUBLIC_API_URL` に `https://<host>`、`POCKET_RP_DOMAIN` に `<host>` を指定し、Associated Domainsと署名設定を合わせて `apps/mobile` をビルド・配布します。`https://<host>/.well-known/apple-app-site-association` の `webcredentials.apps` と署名済みアプリの識別子が一致することを確認します。[モバイルの設定](../../apps/mobile/app.config.ts)

iPhoneへのPushを有効にする場合は、Apple発行のAPNs署名鍵をワーカーに設定します。端末での配信確認と、Entraへの接続を遮断してDBを再接続した後も登録済みユーザーがパスキーでログインし発信・閲覧できるかの確認は、初回登録が完了してから行います。[受け入れ確認](../prototype-acceptance.md)

## アクセスが途切れた後の確認

dev の5つの常駐アプリについて、Azure ポータルの「リビジョンとレプリカ」で稼働中のリビジョンとレプリカ数を確認します。利用者からのアクセスをしばらく空け、Azure Monitor でその間も各アプリが1レプリカ以上だったか確認します。その後、公開ホストの `/_pocket/gateway-health`、`/setup/`、`/admin/`、`/health/ready` への初回アクセスで HTTP 200 が返ることと応答時間を記録します。入口だけが応答した場合は、内部 Web、API、DB のどの経路で失敗したかを個別に確認できます。

100人程度の利用で十分かは、お知らせ公開直後に閲覧が集中する場面で測定します。応答時間と 5xx、API の CPU・メモリ、PostgreSQL の接続数・CPU クレジット、通知の配信待ち件数を記録し、dev のサイズを見直す材料にします。

[前の章](03-entra.md) · [目次](README.md) · [次の章](05-provisioning.md)
