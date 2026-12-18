# pi-po（ピポ）

> **WIP（開発中）**　Azure への配備と Microsoft Entra ID 連携の手順を整備しています。

**[全体の構築手順](docs/setup/README.md)** · [構築の流れを図で見る](docs/pocket-architecture.html#deploy)

<img src="docs/brand/pi-po-wordmark.svg" alt="pi-po の文字ロゴ" height="72" /> &nbsp;&nbsp;&nbsp; <img src="docs/brand/pi-po-icon.svg" alt="pi-po のアプリアイコン" width="72" height="72" />

**ITの今を、手のひらに。** 「pi-po」は、一人ひとりのポケットを表す Personal-Pocket、緊急車両のサイレン「ピーポーピーポー」、仲間を表す People を重ねた名前です。

IT部門が全社員に障害情報・復旧報・新機能や使い方を届けるアプリです。普段見る「ITからのお知らせ」を、社内ネットワークやEntra IDの障害時もpi-poのパスキーで確認できます。社員が作るグループチャットからは、個人の連絡先を交換せずに同僚と連絡できます。[初版仕様](docs/mvp-spec.md)・[構成資料](docs/pocket-architecture.html)・[名前とロゴ](docs/pocket-architecture.html#identity)

旧名は Pocket です。既存のパスキーや配布設定との互換性を保つため、パッケージ名、環境変数、DB、アプリ識別子などの内部名には `pocket` が残ります。診断版 **pi-po 0.1.0（ビルド4）** のiPhone実機で、登録済みのパスキーによるログインと通知先登録を確認しました。管理WebからのPush受信、自動SCIM、Android実機の検証は残っています。

文字ロゴとアイコンの[共通の原稿](packages/design-tokens/src/brand.ts)から、[配布用SVG・PNG](docs/brand/)とExpo用アイコンを書き出しています。[横長ロゴ](docs/brand/pi-po-logo.svg)は明るい背景、[白抜きロゴ](docs/brand/pi-po-logo-inverse.svg)は濃い背景に使用します。

## ローカルで試す

Docker Composeが使える環境（macOSではOrbStackなど）を用意します。デモはローカル専用で、架空の社員としてログインできます。インターネットへ公開せず、実データや会社の認証情報を入れないでください。

```sh
git clone https://github.com/hrkd83/pi-po.git
cd pi-po
```

初回はPython、Expoのビルド用Node.js、PostgreSQLのイメージと依存関係を取得します。

```sh
docker compose up --build -d --wait
```

ComposeはAlembicの移行処理を完了してからAPIとワーカーを起動します。公開ポートはゲートウェイに割り当て、社員登録Web、管理Web、FastAPIへパスに応じて中継します。既存の `pocket-prototype_pocket_data` ボリュームは引き続き使えます。

| 画面 | URL |
| --- | --- |
| 社員アプリのブラウザ版 | [http://localhost:3000/](http://localhost:3000/) |
| 社員向け初回登録Web | [http://localhost:3000/setup/](http://localhost:3000/setup/) |
| IT部門の管理Web | [http://localhost:3000/admin/](http://localhost:3000/admin/) |
| FastAPIのAPI一覧（デモ環境） | [http://localhost:3000/docs](http://localhost:3000/docs) |

Windows で FastAPI を起動した場合も、モバイルの Web プレビューでグループやお知らせの詳細 URL（例 `/groups/test`）を直接開いたり、再読み込みしたりできます。

- **障害情報と復旧報**：管理Webで「IT部門」を選んでログインし、影響範囲や回避策を入力して全社員に公開します。社員アプリでデモ社員を選び、「ITからのお知らせ」で詳細を開きます。管理Webで既読状況を確認し、続報を追加して復旧を案内できます。続報の公開後は、最新版の未読者に対して再通知操作を試せます。
- **新機能と使い方**：管理Webから新機能の案内やITのお知らせを作成します。社員アプリでは障害情報と同じ一覧から読み進められます。
- **グループチャット**：社員アプリでグループを作り、もう一人のデモ社員を追加します。別のタブやブラウザウィンドウでその社員として入り、両方から投稿します。
- **パスキー** — `/setup/` でデモユーザーを選び、登録用QRを表示します。Macの別タブで登録リンクを開き、パスキーを作ります。両方の画面で照合コードを確認し、開始したタブで承認してからパスキーでログインし直します。

`docker compose down` で停止しても、ローカルDBのデータは残ります。ポートを変更する場合は `POCKET_PORT` と `PUBLIC_ORIGIN` のポートを揃えてください。

既存の環境を更新する場合も同じコマンドを使います。アプリのURLとパスキーのRP IDを揃えたまま更新してください。移行が失敗した場合は、`docker compose logs migrate` で原因を確認できます。

## Azureへの導入

最初に Azure パブリック DNS ゾーンと dev の公開ホスト名を用意します。ゲートウェイの配備後、Azure DNS の CNAME・TXT と Container Apps のマネージド証明書を設定します。同じ HTTPS ホストを Entra の戻り先、SCIM、パスキー、モバイルアプリに使います。環境固有の値と検証記録は `.local/` に保存します。[公開 DNS の準備](docs/setup/00-public-dns.md)・[全体の構築手順](docs/setup/README.md)

`infra/cloudflare/` はローカルで iPhone を検証するためのトンネル設定例などを置く場所です。Azure 配備では Azure DNS と Container Apps の標準 ingress を使います。

Azure Developer CLI（`azd`）で配備します。新規の dev では、製品名、環境名、専用 VNet とサブネットの CIDR を `.local/dev/params.local.json` に記入します。`foundation` でサービス用 RG（例 `rg-dev-pi-po-svc`）と基盤を作り、イメージを登録してから同じ RG にアプリを配備します。SKU・CPU・メモリ・レプリカ数には環境ごとの標準値を使います。dev は公開ゲートウェイから内部Web・API、ワーカーまで各1レプリカ以上です。[dev の入力例](params/dev.example.json)・[環境別の標準サイズ](infra/config/capacity/)・[構築手順の第1章](docs/setup/01-prerequisites.md)

このリポジトリのGitHub Actionsはビルドと検証のみを行います。Azureへのデプロイ、端末への配布、実際のPush送信は行いません。

## ワークスペースで開発する

クローン後、リポジトリ直下で次を一度実行して Git フックを有効にします。push 前に実行するテストの依存関係もセットアップしてください。[ローカルテストの手順](docs/local-tests.md)

```sh
node scripts/check-public-data.mjs install
```

フックはステージした内容、コミット情報、push する履歴を検査します。送信する更新がある場合は、機微情報チェックに続いて `pnpm verify` を実行し、失敗すると push を中断します。この自動テストはフックを有効にしたクローンで動きます。

GitHub では PR と push で `Public data check` を自動実行します。公式 `main` へのマージに必須のステータスチェックはこの1件です。Docker Compose のビルドとスモークテストを含む `pi-po CI` は、必要なときに Actions 画面から手動で実行できます。[機微情報チェックと監査タグの手順](docs/public-data-check.md) · [手動 CI の定義](.github/workflows/ci.yml)

| 場所 | 役割 |
| --- | --- |
| `apps/mobile` | Expo Routerで社員アプリを実装。iOS・Androidと確認用Webを共通のコードで構成 |
| `apps/registration` | 社員向け初回登録Web。React Router Framework Modeで独立ビルドし、`/setup/` に配信 |
| `apps/web` | IT部門の管理Web。React Router Framework Modeで独立ビルドし、`/admin/` に配信 |
| `apps/api` | uv管理のFastAPI。社員・認証、発信、チャット、通知のモジュールとAlembic移行を管理 |
| `packages/api-client`、`packages/design-tokens` | APIの型・HTTPクライアント、UIの共通値 |
| `params/`、`infra/` | azd の配備入力と Bicep。ネットワーク・Container Apps・サービスの定義は `infra/modules/`、従来の直接配備と個人検証は `infra/bicep/`。 |

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm api:generate
pnpm api:check
pnpm test:smoke
```

`pnpm api:generate` はPython 3.13とuvを使い、FastAPIのOpenAPIから共有型を生成します。`pnpm test:smoke` は起動中のデモAPIが対象です。発信やチャットの試験データを作るため、`POCKET_TEST_ORIGIN` を使って試験専用のCompose環境を指定できます。

Webの成果物は `pnpm --filter @pocket/registration build` と `pnpm --filter @pocket/web build` で個別に生成できます。稼働中のローカル環境で社員登録Webだけを更新する場合は `docker compose up --build --no-deps -d --wait registration` を使います。管理Webの対象サービスは `web` です。

## Azure に配備する

構築には `azd up` を使います。`.local/<環境名>/params.local.json` の `phase` を切り替え、各段階で同じコマンドを実行します。[構築手順](docs/setup/README.md)・[infra の構成](infra/README.md)

### 従来の Bicep を直接適用する場合

`infra/bicep/main.bicep` はVNet、プライベート接続のPostgreSQL Flexible Server、Container Apps環境、ACR、Key Vault、Log Analyticsを定義します。`infra/bicep/environments/` のパラメーター例を配備先に合わせて使います。ベース構築にはイメージが不要です。適用前に `what-if` を実行し、作成するリソースとパラメーターを確認します。

1. CIでテストを通した構成からAzure向けの `linux/amd64` イメージを作成し、ACRに登録します。ルートの `Dockerfile` のターゲットは `registration`（社員登録Web）、`web`（管理Web）、`gateway`（公開ゲートウェイ）、`api-runtime`（FastAPI・ワーカー・移行Job）です。配備にはACRに登録した各イメージのダイジェストを指定します。
2. PostgreSQLへ到達できるVNet内の管理環境から、移行用とアプリ用のDBユーザーを用意します。接続には `sslmode=verify-full` を使います。Key Vaultに保持する初期DB管理、移行、実行の認証情報は、環境変数とsecureパラメーターでBicepに渡します。
3. APIイメージのダイジェストを指定して移行Jobを作り、`python -m pocket.migrate` を一回実行します。初回は移行成功後にAPIとワーカーを有効にし、Webとゲートウェイのイメージを指定します。EntraのコールバックURLとパスキーのRP IDをゲートウェイの公開ホストに揃えます。独自ドメインを使う場合は、ドメインと証明書をゲートウェイに関連付けます。
4. Webの更新では対象のContainer Appだけに新リビジョンを作り、新旧の切替もそのアプリだけで行います。APIにスキーマ変更がある場合は専用Jobで移行します。モバイルはEAS Build／Submitとストアの検証配布を使い、既存版のAPI契約を維持します。

| Web | Azure上のContainer App | 環境別Bicepパラメーターの入力 |
| --- | --- | --- |
| 社員登録 | `pocket-<環境>-registration` | `POCKET_REGISTRATION_IMAGE_DIGEST`、`POCKET_REGISTRATION_LIVE_REVISION` |
| 管理 | `pocket-<環境>-web` | `POCKET_WEB_IMAGE_DIGEST`、`POCKET_WEB_LIVE_REVISION` |

初回稼働時は `deployApi=true`、`deployWorker=true` と各イメージのダイジェストを指定します。ゲートウェイは `POCKET_GATEWAY_IMAGE_DIGEST`、公開ホスト名は `POCKET_PUBLIC_HOSTNAME` で指定します。既定のホスト名はBicepの `gatewayHost` 出力で確認できます。独自ドメインを使う場合は `POCKET_CUSTOM_DOMAIN_CERTIFICATE_ID` に証明書のリソースIDを指定します。

Webを単体で更新するときは、対象アプリの現在のリビジョンを `az containerapp ingress traffic set --revision-weight <旧リビジョン>=100` で固定します。対象アプリに対して `az containerapp update --image <ACR>/<リポジトリ>@<ダイジェスト>` を実行し、検証後に新リビジョンを100%にします。切り戻しは同じアプリで旧リビジョンを100%に戻します。次回のBicep適用時に、稼働させるダイジェストと固定先をパラメーターに反映します。[Container Appsのリビジョンとトラフィック](https://learn.microsoft.com/en-us/azure/container-apps/traffic-splitting)

配備先には `POCKET_ENTRA_TENANT_ID`、`POCKET_ENTRA_CLIENT_ID` と、証明書式の `POCKET_ENTRA_CLIENT_PEM` または `POCKET_ENTRA_CLIENT_SECRET` の一方を設定します。APNsの鍵はワーカーだけに渡します。発信担当は `POCKET_ENTRA_ADMIN_OBJECT_IDS`、SCIM用のトークンは `POCKET_SCIM_TOKEN` で渡します。[配備パラメーター一覧](infra/bicep/README.md)

## Entra検証テナントに接続する

### Mac上でOIDCとパスキーを試す

1. 検証テナントに単一テナントのアプリ登録を作ります。認証プラットフォームは **Web**、リダイレクトURIは `http://localhost:3300/api/entra/callback` です。テスト社員は、そのテナントで会社が許可している方法でサインインできるアカウントを使います。[MicrosoftのWebリダイレクトURI](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri)
2. `.env.example` を `.env.entra-test` にコピーし、`POCKET_PORT=3300`、`PUBLIC_ORIGIN=http://localhost:3300`、`POCKET_IMAGE=pocket-prototype:entra-test`、`DEMO_MODE=false` にします。`ENTRA_TENANT_ID`、`ENTRA_CLIENT_ID`、`ENTRA_CLIENT_SECRET` と長いランダム値の `SCIM_TOKEN` を設定します。IT担当としての試験も行う場合は、そのテスト担当者のオブジェクトIDを `ENTRA_ADMIN_OBJECT_IDS` に指定します。一般社員での試験は空欄のまま行います。
3. `docker compose --env-file .env.entra-test -p pocket-entra-test up --build -d --wait` で、デモ環境と別のDBに起動します。下記のコマンドで同じテスト社員を先にpi-poの社員台帳に登録します。
4. PCで [社員向け初回登録Web](http://localhost:3300/setup/) を開き、「Entra IDで本人確認」を選びます。Entraから戻ると同じ `/setup/` でQRを発行できます。登録リンクをMac上の別タブで開き、パスキーを作成します。PCで照合コードを照合・承認し、別タブで改めてパスキーでログインします。登録用セッションで管理APIへは入れません。

OIDCはFastAPIで認可コード＋PKCEを処理します。初回の本人確認には、会社が許可している既存のEntra認証方法とMFAを使います。登録後のパスキーはpi-poで検証します。[MicrosoftのOIDC](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc)

EntraのOIDCはMac上のブラウザがlocalhostへ戻るため、公開ホスティングなしで接続を確認できます。自動SCIM同期を使う場合は、Entraから到達できるHTTPSの `/scim/v2`、同期対象と `objectId` → `externalId` の属性マッピングを設定します。ローカルでは下記の手順で、同じテスト社員を直接登録できます。

```sh
docker compose --env-file .env.entra-test -p pocket-entra-test exec \
  -e POCKET_TEST_USER_OBJECT_ID=00000000-0000-0000-0000-000000000000 -T pocket python - <<'PY'
import json
import os
from urllib.request import Request, urlopen

user = {
    'schemas': ['urn:ietf:params:scim:schemas:core:2.0:User'],
    'userName': 'pocket-test@example.com',
    'externalId': os.environ['POCKET_TEST_USER_OBJECT_ID'],
    'displayName': '検証社員',
    'active': True,
}
request = Request('http://localhost:3000/scim/v2/Users', method='POST', data=json.dumps(user).encode(), headers={
    'Content-Type': 'application/scim+json',
    'Authorization': 'Bearer ' + os.environ['SCIM_TOKEN'],
})
with urlopen(request, timeout=10) as response:
    print(response.status)
PY
```

`POCKET_TEST_USER_OBJECT_ID` は検証テナントでログインする社員の **ユーザーのオブジェクトID** に置き換えます。FastAPIはIDトークンのテナントIDとオブジェクトIDで台帳と照合します。[MicrosoftのIDトークンクレーム](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference)・[EntraのSCIM設定](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups)

### iPhoneの個人検証はAzureに短時間だけ配備する

[Azure配備手順](infra/bicep/README.md)と[受け入れシナリオ](docs/prototype-acceptance.md)を参照してください。本人1名の登録から自分宛ての通知と既読まで確認し、専用グループを撤去します。

個人AzureではDB移行0003と増分デプロイに成功しました。更新したAPI・ワーカー、社員登録Web、管理Webと既存のゲートウェイで4アプリすべての起動を確認しました。両Web、DB接続、Entraへの転送、Apple CDNの関連付けファイルを確認し、SCIMは検証用の設定どおり無効（HTTP 503）です。

- `pilot-foundation.bicep` と `pilot.bicep` が個人用です。共用ACRに置くイメージは `registration`、`web`、`gateway`、`api-runtime` から生成します。Macは公開しません。
- 共用ACRの検証用トークンは、この4リポジトリの読み取り専用です。検証環境の撤去時に失効させ、専用スコープマップも削除します。
- 個人AzureではゲートウェイがAppleの関連付けファイルと、ブラウザ向けの登録案内（`/` と `/enroll`）を直接返します。[配布IPA・Azure・Apple CDNの照合手順](infra/bicep/README.md#登録済みiphone-1台への配布)と、iPhoneでの動作確認は分けて記録します。
- P01-Rの案内文にはパスワード管理アプリのロック解除を確認する手順を追加しました。次回のビルドから反映されます。
- パスキー作成が中断されたら、PCの社員登録Webで「新しいQRを発行」を選び、pi-poで読み直します。登録用QRは最長5分、作成要求を受け付けると使用済みになります。
- 個人Azure向けのビルド4はログイン画面の「パスキーの接続を確認」で、登録用QRを使わずにAzureとApple CDNのアプリID、端末の応答を確認できます。鍵の作成・ログインは行いません。iOSの診断番号は `pnpm` のパッチで分類します。
- iPhoneのビルド4用に、発行から **24時間** 有効な配布用QRを発行しました。配布用QRはiPhoneの標準カメラで、会社PCに表示される初回登録用QRはpi-poアプリで読み取ります。
- iPhoneアプリはリポジトリ直下で `source scripts/iphone-env.sh` を実行してからビルドします。[設定例](.env.iphone.example)を基に、Git管理外の `.env.iphone` に `POCKET_RP_DOMAIN`（ホスト名のみ）、`APNS_TEAM_ID`、`APNS_BUNDLE_ID`、`APNS_ENVIRONMENT` を指定します。Ad Hocでは配布用署名と `production` を使います。Entraの戻り先と関連ドメインも同じホストに揃えます。
- 公開中の検証ホストをApple CDNと照合する場合に限り、`POCKET_PILOT_CDN_HOST` に `POCKET_RP_DOMAIN` と同じホスト名を設定します。未設定の場合、接続診断は非表示です。通常ビルドには検証用の設定を使いません。
- Macだけで事前試験を行う場合は、`.env.iphone` に検証用テナント、クライアントID、SCIMトークンを追加し、`.pocket-local/entra.pem` に検証用の証明書と対応する秘密鍵を保管します。専用のCompose環境はデモとExpo Webを無効にし、`127.0.0.1:3310` に限定します。次のコマンドは検証用イメージを作り、指定時間でDBを保持したまま停止します。

```sh
docker compose -p pocket-iphone --env-file .env.iphone -f compose.yaml -f compose.iphone.yaml build pocket gateway registration web
python3 scripts/iphone-session.py --minutes 10
```

### スマホ実機でQRを読み取る

PCとスマホの両方から開け、両端末が信頼する証明書を使った検証用HTTPSホストを用意します。`.env.entra-test` の `PUBLIC_ORIGIN` をそのHTTPSオリジンにして、Entraに **同じオリジンの `/api/entra/callback`** をWebのリダイレクトURIとして追加します。PCでもそのHTTPSホストの `/setup/` から開始します。QRのURLとRP IDもこの設定に合わせます。

- **スマホのブラウザ版** — カメラでQRを読み取り、HTTPSの社員アプリのブラウザ版でパスキーを作ります。PCで照合コードを確認して登録を承認し、スマホでパスキーログインを試します。
- **iOS・Androidのネイティブ版** — 同じHTTPSホストとアプリを関連付け、開発ビルドの中からQRを読み取ります。設定項目は下の「ネイティブアプリの確認範囲」を参照してください。

## ネイティブアプリの確認範囲

Expoプロジェクトは [apps/mobile](apps/mobile) にあります。Dockerイメージは社員アプリの**ブラウザ版**をビルドします。iOS・Androidの実機ではExpoの開発ビルドを作り、`EXPO_PUBLIC_API_URL` に端末から到達できるpi-poのHTTPS URL、`POCKET_RP_DOMAIN` にRP IDのホスト名を設定します。iOSのアプリID、Androidのパッケージと署名、サーバーが許可するパスキーのoriginは `.env.example` を参照してください。APIは設定時に `/.well-known/apple-app-site-association` と `/.well-known/assetlinks.json` を配信します。ネイティブビルドには別途XcodeまたはAndroid SDKと署名設定が必要です。[Expoの開発ビルド](https://docs.expo.dev/develop/development-builds/introduction/)・[Appleの関連ドメイン設定](https://developer.apple.com/documentation/xcode/supporting-associated-domains)・[Androidの認証情報共有設定](https://developer.android.com/identity/credential-manager/prerequisites)

FastAPIはAPIとSCIMの受け口を提供し、ローカルではExpoのブラウザ版も配信します。AzureのBicep構成では `POCKET_MOBILE_PREVIEW=false` でExpo Webプレビューを無効にします。社員登録Webと管理Webはそれぞれのコンテナから配信します。社員データや履歴はPostgreSQLに保存します。チャットの新着は定期取得し、配信対象はローカルの記録で確認します。ワーカーは期限切れの認証データを整理し、設定時はAPNsへ送信します。実機への配信は未検証です。AndroidのFCMは次段階、Cosmos DBは将来の検討対象です。

## ライセンス

[MIT License](LICENSE) を適用します。依存ライブラリに対するパッチの著作権表示は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) に記載しています。
