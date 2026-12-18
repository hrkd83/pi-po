# pi-po の Azure 配備

Container Apps の既定の HTTPS ホストでゲートウェイを公開し、Entra の Web アプリと SCIM の接続先を設定します。このディレクトリの `main.bicep` は API の OIDC クライアント認証に証明書またはシークレットを使います。API 専用マネージド ID によるフェデレーション資格情報（FIC）を使う場合は、[v2 の配備手順](../README.md)に従い、`infra/main.bicep` から配備してください。[Azure 配備手順](../../docs/setup/README.md)・[Microsoft Entra ID の設定](../../docs/setup/03-entra.md)

## 失効処理を含むAPIの更新

既存DBには、SCIMの書き込みとログインを一時停止して旧APIへの流入を止めたうえで、更新版の移行ジョブを先に適用します。`0003_revoke_passkeys` はSCIMで無効化・削除された社員の公開鍵と、監査履歴から判定できる復帰前の公開鍵を消去します。手動停止だけの鍵は維持します。対象者のセッションと通知先は解除されます。移行後は失効処理を備えたAPIで再開し、失効を扱えない旧版への切り戻しは避けてください。社員登録Web、管理Web、NGINX、iPhoneアプリはこの変更に伴う再ビルドが不要です。

## 基盤も作成する場合の Bicep 設定

azd で新規配備する手順と環境別の標準設定は [infra の構成](../README.md) と [構築手順](../../docs/setup/README.md) に記載しています。以下は従来の Bicep 直接配備と iPhone 検証用テンプレートの手順です。


VNet、Azure Database for PostgreSQL、ACR、監視基盤も同じ配備で作成する場合は [main.bicep](main.bicep) を使います。配備先に合わせて [パラメーターファイル](environments/) を一つ選び、リージョン、アドレス範囲、SKU を確認します。API と worker は別の Container Apps として各1台以上で稼働します。

1. 配備先の `POCKET_DB_ADMIN_PASSWORD` とネットワーク設定で基盤を用意し、4イメージを ACR に格納します。API と移行用の DB 接続 URI は `sslmode=verify-full` を指定し、`POCKET_DATABASE_URL` と `POCKET_MIGRATION_DATABASE_URL` に分けます。
2. `POCKET_IMAGE_DIGEST` で移行ジョブを用意し、手動実行の成功を確認します。初回は `POCKET_DEPLOY_API` と `POCKET_DEPLOY_WORKER` を既定の `false` にします。
3. 両方を `true` にし、公開ホスト、各 Web と gateway のダイジェスト、独自ドメインを使う場合は TLS 証明書、以下の認証・配信設定を渡して稼働させます。

| 設定 | 環境変数 |
| --- | --- |
| Entra OIDC | `POCKET_ENTRA_TENANT_ID`、`POCKET_ENTRA_CLIENT_ID` と、X.509 公開証明書と対応する RSA 秘密鍵を1つにした `POCKET_ENTRA_CLIENT_PEM`。API だけにファイルとしてマウントします。従来の `POCKET_ENTRA_CLIENT_SECRET` との同時指定はできません。 |
| 社員同期・iPhone | `POCKET_SCIM_TOKEN`、`POCKET_ENTRA_ADMIN_OBJECT_IDS`、`POCKET_IOS_APP_IDS` を配備先の設定に合わせます。 |
| APNs | `POCKET_APNS_KEY_PEM`（.p8 全文）、`POCKET_APNS_KEY_ID`、`POCKET_APNS_TEAM_ID`、`POCKET_APNS_BUNDLE_ID`、`POCKET_APNS_ENVIRONMENT`（`sandbox` または `production`）。鍵を省略すると Push 無効です。API には有効状態、環境、Bundle ID のみ渡し、秘密鍵は worker だけにマウントします。 |

PEM は改行を保ったまま CI の機密変数などから渡します。`build-params` の生成物には機密値が含まれるため、共有・保存しないでください。このテンプレートとパラメーターのコンパイルは確認済みです。この構成の Azure への適用と動作確認は未実施です。

## 一時的な iPhone 検証用の最小構成

個人の Azure では、Japan East の検証専用リソースグループに `pilot-foundation.bicep`、次に `pilot.bicep` を増分モードで適用します。ACR と権限付与、公開 DNS、TLS 証明書、Entra・Apple は別管理です。

### 登録済みiPhone 1台への配布

`pilot-download.bicep` は個人用リソースグループに一時ストレージと匿名アクセス無効の `adhoc` コンテナを作ります。このテンプレートは端末への一時配布に使います。

1. 配布証明書と端末を指定したAd HocプロファイルでIPAを署名します。Bundle ID、`webcredentials`、`aps-environment=production` と、アプリに含まれるAPIのホストを確認します。
2. [設定例](../../.env.iphone.example)を基にGit管理外の `.env.iphone` を用意し、公開検証用のホスト名を `POCKET_RP_DOMAIN` と `POCKET_PILOT_CDN_HOST` に指定します。Appleの `APNS_TEAM_ID`、`APNS_BUNDLE_ID`、`APNS_ENVIRONMENT` も指定します。リポジトリ直下で `source scripts/iphone-env.sh` を実行し、`scripts/check-iphone-association.py <署名済みIPAのパス>` で署名済みのApp ID・関連ドメインと、公開サイト・Apple CDNの関連付けファイル（AASA）を照合します。実機上の取得状況は別に確認します。照合後、IPA、マニフェスト、インストール用HTMLを登録します。配布用QRから開くページと各ファイルには、発行から24時間有効なHTTPSの読み取り専用リンクを使います。配布用QRやリンクをログやリポジトリに保存しません。
3. 本人のiPhoneから開いてインストールします。リンクを知る人は期限内にファイルを取得できるため、配布ページを転送しないでください。検証が終わったら、配布ストレージも専用グループごと撤去します。

### 個人検証の基盤

1. `pilot-foundation.bicep` に保護パラメーター `dbAdministratorPassword` を渡します。管理者名は既定で `pocket_admin` です。VNet 内に Container Apps 用の `10.82.0.0/24` と PostgreSQL 用の `10.82.1.0/26` を委任し、プライベート DNS を接続します。PostgreSQL 17 は B1ms、32 GiB、HA なし、バックアップ7日で、公開接続は無効です。[PostgreSQL のプライベート接続](https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-private)
2. 共用 ACR の `LegacyRegistryPermissions` では、pi-po 検証用の `gateway`、`registration`、`web`、`api` の4リポジトリだけに `content/read` を持つトークンを `registryToken` に渡します。スケールゼロからの再起動時にも取得できるよう、検証期間中の資格情報の有効性を確認します。レジストリ全体への `AcrPull` は不要です。[リポジトリ単位の ACR トークン](https://learn.microsoft.com/en-us/azure/container-registry/container-registry-token-based-repository-permissions)
3. 基盤の出力 `location`、`existingEnvironmentId` を `pilot.bicep` の同名パラメーターに渡します。`databaseHost` と `databaseName` を使い、管理者用の `migrationDatabaseUrl` と `pocket_runtime` 用の `databaseUrl` を作成します。
4. 空の社員台帳で1人の検証を始める場合は、`pilotRuntimePassword` に `pocket_runtime` と同じパスワードを渡します。移行ジョブが `python -m pocket.migrate` でスキーマを更新し、実行用ロールと `entraAdminObjectIds` の先頭1人の社員レコードを作成します。Mac から直接 DB に接続する必要はありません。以降の通常の移行では `pilotRuntimePassword` を省略します。

検証完了後は共用 ACR を残し、pi-po 検証用トークンを削除して失効させ、専用スコープマップも削除します。検証専用の公開 DNS と資格情報を整理し、対象を確認して専用リソースグループを撤去します。VNet 統合に伴って Azure が作る管理用リソースグループ（既定で `ME_` 始まり）は直接変更せず、撤去後に残存を確認してください。[Container Apps の管理対象リソース](https://learn.microsoft.com/en-us/azure/container-apps/custom-virtual-networks)

### 検証用アプリの接続条件

1. **ネットワーク**　既存 DB や共用 ACR が閉域限定なら、双方の名前解決と接続が可能な既存 Container Apps 環境を `existingEnvironmentId` に指定します。外部から検証ホストに到達できる公開経路も確認します。[Container Apps のネットワーク](https://learn.microsoft.com/en-us/azure/container-apps/networking)
2. **既存 ACR**　4イメージを格納し、ダイジェストを記録します。移行ジョブと全アプリは `registryToken` を優先します。トークンを省略して `registryIdentityId` を使う場合は、既存 ID の pull 権限と ACR の ARM audience トークン許可を確認します。[マネージド ID による pull](https://learn.microsoft.com/en-us/azure/container-apps/managed-identity-image-pull)
3. **Azure Database for PostgreSQL**　既存サーバー上の pi-po 専用 DB に API・worker と移行ジョブから TCP 5432 で直接接続します。URI は `postgresql://<user>:<password>@<server>.postgres.database.azure.com:5432/<db>?sslmode=verify-full`。ユーザー名・パスワードの予約文字をパーセントエンコードします。URI 内の `sslmode` は環境変数より優先されます。証明書検証が失敗したら FQDN と信頼するルート CA を確認してください。[接続要件](https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-public)と[TLS 設定](https://learn.microsoft.com/en-us/azure/postgresql/flexible-server/how-to-connect-tls-ssl)
4. **証明書式 OIDC**　検証テナントの Entra アプリに公開証明書を登録し、Web リダイレクト URI を `https://<検証ホスト>/api/entra/callback` にします。API が `ENTRA_CLIENT_PEM_FILE` から署名鍵を読み、認可コードの交換時に PS256 でクライアント認証します。クライアントシークレットは不要です。[Entra の証明書資格情報](https://learn.microsoft.com/en-us/entra/identity-platform/certificate-credentials)

### 検証用テンプレートの入力

| パラメーター | 用意するもの |
| --- | --- |
| `existingEnvironmentId`, `location` | 既存環境の完全なリソース ID と、その環境のリージョン。Consumption プロファイルと `pocket-pilot-*` の名前の空きを確認。ID 未指定時は独自 VNet なしで新しい環境を作成 |
| `registryServer`, `registryToken` | 既存 ACR のログインサーバー名と、`username`（トークン名）、`password` を含む保護オブジェクト。トークン使用時はマネージド ID を割り当てません。トークン省略時のみ `registryIdentityId` が必須です。 |
| `images` | `gateway`, `registration`, `web`, `api` の各キーに `リポジトリ@sha256:ダイジェスト` を指定。Dockerfile のターゲットは順に `gateway`, `registration`, `web`, `api-runtime`。Linux amd64 向けにビルドする |
| `databaseUrl`, `migrationDatabaseUrl` | 外部 PostgreSQL の実行用と移行用の接続 URI。どちらもホスト名で接続し `sslmode=verify-full` を指定する。専用 CA が必要なら `postgresRootCertificate` に公開 CA 証明書の PEM を渡す |
| `pilotRuntimePassword` | 初回の任意設定。英数字・ハイフン・アンダースコアからなるランダムな32〜256文字。移行ジョブだけに `POCKET_PILOT_RUNTIME_PASSWORD`、`POCKET_PILOT_OPERATOR_ID` とテナント ID の組を渡します。未指定時は通常のスキーマ移行のみです。 |
| `publicHostname`, `iosAppIds` | スキームなしの検証ホスト名と、署名に使う Application Identifier（アプリ ID プレフィックスと Bundle ID をドットで連結）。このホスト名を WebAuthn の RP ID としても使う |
| `entraTenantId`, `entraClientId`, `entraAdminObjectIds` | 検証テナント ID、アプリ ID、発信担当のユーザーオブジェクト ID のカンマ区切り。OIDC 発行者はテナントから API が検証する |
| `entraClientPem`, `scimToken` | 登録済みの X.509 公開証明書と対応するパスフレーズなしの RSA 秘密鍵を改行を保ってまとめた PEM。SCIM 専用トークンは任意で、未指定時は自動同期無効（SCIM API は 503）です。 |
| `apns` | 省略すると Push 無効。有効にする場合は `teamId`, `keyId`, `bundleId`, `environment`（`sandbox` または `production`）、`keyPem`（改行を保持した .p8 全文）を含む保護オブジェクト |

接続 URI と秘密情報は保護パラメーターです。Git 管理外の権限を絞ったパラメーターファイルまたは CI の機密変数から渡してください。

### 検証環境の手順

1. `bicep build pilot.bicep --stdout > /dev/null` で構文を確認する。初回は `deployApps=false` のまま、専用グループに増分モードで適用する。
2. 出力 `migrationJobName` のジョブを手動で1回起動する。移行が成功したら、`pilotRuntimePassword` を外し、`deployApps=true` を指定して再適用する。API と worker の `databaseUrl` は変更しない。
3. 個人環境では出力 `gatewayHost` の既定FQDNと `publicHostname` の一致を確認する。独自ドメインを使う場合のみ、DNS と所有権を確認し、同じ環境に用意した TLS 証明書のリソース ID を `customDomainCertificateId` に追加して再適用する。
4. 検証ホストで `/_pocket/gateway-health`、`/health/ready`、`/setup/`、`/admin/`、`/.well-known/apple-app-site-association` を確認する。個人検証はジョブで作成した1人で初回登録を試す。SCIM を試す場合のみ接続先を `https://<検証ホスト>/scim/v2` に設定し、対象社員を同期する。
5. 検証ホストを変える場合は iPhone ビルドのホスト指定、`EXPO_PUBLIC_API_URL`、Associated Domains を合わせて再ビルド・署名する。RP ID が変わる場合はパスキーを登録し直す。

### 検証用テンプレートの制約と検証範囲

- 4アプリとも最小0・最大1レプリカです。初回アクセス時は起動待ちが発生します。API と同じレプリカの worker は稼働中に outbox を処理し、0台になると停止します。保留分の再試行は次の API 起動まで遅れる場合があります。常時稼働・冗長化が必要な用途には適しません。
- API と worker の環境変数と秘密ファイルのマウントを分けています。同じ Container App 内にあり、管理権限の境界は共有します。シークレット更新時は対象のリビジョンの再起動も確認します。
- アプリとブラウザは gateway の HTTPS 443 を使います。gateway から各内部アプリの ingress へも HTTPS 443 で接続し、各 FQDN を Host・SNI・証明書検証に使います。TLS 終端後のコンテナ待受は API が HTTP 3000、各 Web と gateway が HTTP 8080 です。nginx のテンプレート変更時には変換を再検証してください。[Container Apps のポート設定](https://learn.microsoft.com/en-us/azure/container-apps/ingress-how-to)
- 個人Azureの初回配備ではDB移行と本人1名の台帳作成、4アプリ配備、ゲートウェイ経由の両WebとDB接続、Entraへの転送、Apple CDNでの関連付けファイル取得を確認しました。
- 再配備では移行ジョブで `0003_revoke_passkeys` の適用に成功し、増分デプロイでAPI・ワーカー、社員登録Web、管理Webを更新しました。既存のゲートウェイを含めて4アプリの準備完了を確認しました。両Web、DB接続、Entraへの転送、Apple CDNの関連付けファイルを確認し、個人検証で無効にしたSCIMはHTTP 503を返しました。
- 登録済みの検証用iPhone 1台向けに pi-po 0.1.0（ビルド4）をAd Hoc署名し、アプリと同梱の11個のフレームワークの署名を検証しました。IPA、マニフェスト、配布ページの匿名取得が拒否されることと、配布ファイルのハッシュとMIMEタイプの一致を確認し、24時間有効な配布用QRを発行しました。ビルド3はP01で作成処理が中断しました。ビルド4の実機診断ではアプリID一致とAS1004-Rを確認しました。その後、同じホストで登録済みパスキーによるログインと通知先の登録に成功しました。管理WebからのPushの実受信は未確認です。診断追加によるAzureのリソース変更はありません。
- 個人検証用の `pilot.bicep` は、ゲートウェイでAASAを `iosAppIds` から生成して直接配信します。API起動待ちを避け、ゼロスケールは維持します。`/` と `/enroll` はブラウザ向けの静的な案内で、QRを消費しません。
- 配布リンクの期限切れやスケールゼロだけでは、ロードバランサー、固定IP、DBストレージ等の費用は止まりません。
