# pi-po（ピポ）初版仕様

個人Azureにpi-poを再配備し、登録済みのiPhone 1台向けに **pi-po 0.1.0（ビルド4）** をAd Hoc配布した。AzureでパスキーによるログインとiPhoneの通知先登録の成功を確認した。実機の通知テストで旧アイコンが表示されたとの報告があり、[通知の経路と表示を切り分け中](#iphoneのpush配信)。SCIM無効化・削除によるパスキーの恒久失効はローカルで検証し、DB移行0003を個人Azureに適用済み。自動SCIMは個人環境では無効のまま、会社環境で検証する。

## 目的と初版の範囲

pi-poは、**IT部門から全社員に、IT環境の稼働状況と新しい機能・使い方を届ける公式チャネル**とする。社員は平時のお知らせと、社内ネットワーク・認証・業務システムの障害時に必要な情報を、同じアプリから確認する。初版には、社員が個人の連絡先を交換せずに自分で作れるグループチャットも含める。

社員は平時に会社PCの**社員向け初回登録Web**でEntra IDによるSSOを行い、**Expo / React NativeのiOS・Androidアプリ**にpi-po専用のパスキーを登録する。発報担当者は社外からアクセスできる管理Webを使い、基盤は **Azure Container Apps** とする。Entra IDとは初回の本人確認をOIDC、社員台帳の同期をSCIMで行う。登録後のログインと利用資格の判定はpi-poで行う。

### 名前とデザイン

正式表記は **pi-po**、読みは **ピポ**。Personal-Pocket は一人ひとりが持ち歩ける情報の置き場、緊急車両のサイレン「ピーポーピーポー」は大事な知らせに気づく音、People は社員同士のつながりを表す。[名前とロゴの図解](pocket-architecture.html#identity)

社員アプリ、社員登録Web、管理Webでブランドを統一する。文字ロゴとアプリアイコンは独立した素材として扱い、吹き出しの形を共通のモチーフにする。

- [文字ロゴ](brand/pi-po-wordmark.svg)は、角の丸い2つの「p」の内側に吹き出しをあしらう。「i」の点をコーラルにし、ハイフンを少し右上がりにする。
- [アプリアイコン](brand/pi-po-icon.svg)は、深いティールの地に白とライムの吹き出しを並べる。2人の会話を表し、高さの違いで「ピー」「ポー」の2音を表現する。

スマホのログイン画面では文字ロゴを単独で表示し、[イラスト](brand/pi-po-welcome.svg)と「ITの今を、手のひらに。」を添える。ログイン後の社員アプリと両Webのヘッダーでは、シンボルと文字を並べた[横長ロゴ](brand/pi-po-logo.svg)を使う。

深い青緑を文字、ティールを主操作に使い、コーラルをアクセントに添える。障害の状態は文言も添え、色だけに頼らない。サイレンは名前と視覚表現のモチーフで、通知音の仕様は変更しない。

アプリ名、アイコン、パスキー登録時のサービス名（RP名）、プッシュ通知のタイトルを変更し、既存のRP ID、アプリ識別子、内部パッケージ名、DB名、配信パスは維持する。表示名の変更だけでパスキーの再登録は発生しない。会社用にRP IDを変更する場合は新しいパスキーを登録する。

### 現在の実装と確認範囲

| 項目 | ローカルの実装・検証 | 残る実装・検証 |
| --- | --- | --- |
| **新しいロゴと画面** | 社員アプリのWebプレビューは幅390pxでログイン・お知らせ・グループを、PC幅では社員登録Webと管理Webを確認。 | iPhone・Androidでのホーム画面とアプリ内の表示。 |
| **社員登録と管理** | 模擬Entra OIDC、ローカルSCIM、Chromeの仮想パスキーで、一般社員・IT担当のQR登録、PC承認、pi-poへの再ログインと管理権限の判定を確認。登録Webと管理Webの個別ビルド・コンテナ置換も確認。検証テナントではOIDC完了とQR発行、個人Azureでは登録済みパスキーによるログインを確認。 | 検証テナントの自動SCIM、初回登録からPCの6桁照合までの通し試験、Androidでの登録、Azure上での独立切替・切り戻し。 |
| **ITからのお知らせ・チャット** | 発信・続報・復旧、最新版の既読と再通知、グループチャットを実装。履歴はPostgreSQLに保存し、前面で定期取得する。 | 検証テナントの社員同士での会話、社内経路を遮断した受け入れ試験。 |
| **iPhoneへのPush** | 端末登録、APNsへの直接送信、再試行、停止、配信状況の表示を実装。APNsを模擬した自動試験と実機の通知先登録を確認。ビルド4の配布ファイルは新アイコン。 | 実機での旧アイコン表示の原因。端末内テストと分けて、管理Webからの発信、APNs受付、iPhoneでの受信と遷移を確認する。Android向けFCMは次段階。 |
| **個人端末の情報保護** | ネイティブ版にスクショ・録画と表示本文の選択の抑止、iOSにアプリ切替画面の保護を実装。保護完了まで社員画面を隠し、失敗時は再試行できる。 | 会社のMDMに登録していない実機で、OSごとに抑止の効果と限界を確認。 |

### 今回の検証環境と合格条件

**個人のAzureでは数時間、本人1名だけで自分宛ての通知を確認する。** 管理Webと社員アプリを同じ検証アカウントで使う。必要な確認が済んだら直ちに撤去する。初版全体の受け入れは会社のAzureで行う。[受け入れシナリオ](prototype-acceptance.md)に環境別の合格条件を記載した。

| 環境 | 実施内容と確認状況 |
| --- | --- |
| **Mac・ローカル確認済み** | OrbStackでComposeを起動し、動作と1分後の自動停止を確認した。Macは外部に公開せず、Cloudflare Tunnelも使わない。自動停止はローカルの試験結果で、Azureの撤去は別に行う。 |
| **個人Azure・再配備済み** | 東日本の非公開PostgreSQL 17（B1ms、32 GiB）で本人1名の台帳を維持し、移行ジョブが成功。APIとワーカー、社員登録Web、管理Webを更新し、既存のゲートウェイを含む4アプリの準備完了を確認。両WebとDBの疎通、Entraへの転送、Appleの関連付けを確認した。自動SCIMは無効（503）。共用ACRの検証用4リポジトリへの読み取り権限は撤去時に失効させる。 |
| **配備先で確認する項目** | Azure DNS で用意した公開ホストの HTTPS で、自動SCIM、初回登録、複数人での権限・チャット・未読者への再通知、利用停止、障害時の動作、負荷と切り戻しを確認する。 |
| **Android・次段階** | Expoの共通実装を維持し、FCMを追加して会社環境で実機確認する。iPhoneとは別に結果を記録する。 |

**個人環境の本人確認。** 検証用Entraに単一テナントのWebアプリ、公開証明書、HTTPSのコールバックURIを登録済み。Azure Container Appsの既定のゲートウェイFQDNを `.env.iphone` の `POCKET_RP_DOMAIN` に設定し、[scripts/iphone-env.sh](../scripts/iphone-env.sh) で読み込む。OIDCの戻り先、API、パスキーのRP ID、iPhoneのAssociated Domainsを同じホストに揃えた。`/api/entra/start` からEntraへのリダイレクトとPKCE（S256）、デモ無効、自動SCIM無効（503）を確認。検証テナントでの本人確認、社員台帳との照合、登録用QRの発行とスマホによる作成要求の受付まで確認した。登録済みパスキーによるログインと通知先登録も確認した。端末での保存と6桁照合・PC承認の画面操作は個別に確認していない。

**登録用QRのやり直し。** PCで発行したQRは最長5分間有効。スマホで「この端末にパスキーを作成」を押し、APIが作成要求を受け付けた時点で一度だけ消費する。PCは未使用（`pending`）から作成中（`started`）になるとQRを隠す。作成に失敗したらPCで「新しいQRを発行」を選び、スマホで新しいQRを読み取る。同じPCの登録セッションと社員に属する未確定の登録だけを無効化する。別セッションや確定済みパスキーは維持する。作成結果の検証に成功すると照合待ち（`ready`）になり、6桁を照合してPCで承認すると確定（`confirmed`）する。

**iPhone版の修正と確認範囲。** 旧版では最初の作成要求は成功したが、端末の保存画面が出る前に処理が中断し、続けて同じコードを送った際に「登録コードが無効です」と表示された。初回中断の原因は未確定。ビルド3ではiOSの初回作成に `Passkey.createPlatformKey` を使い、外付けセキュリティキーの作成要求を同時に送らない。Androidの作成と各端末のログイン方法は維持。作成失敗時はエラーの種類と再発行の手順を表示し、同じ画面から使用済みコードを再送させない。自動テストで中断後の再発行と旧コード・旧チャレンジの拒否を確認。実機ではビルド3で P01 を確認。Azureの `/api/enrollment/start` と `/api/enrollment/options` は200で、`/api/enrollment/register` への作成結果は届いていない。ビルド3のP01はライブラリの `BadConfiguration` またはドメイン関連のエラー文をまとめた表示で、原因は未確定。

**ビルド4のiPhone診断。** 個人Azureに接続するiPhone版だけ、ログイン画面の「パスキーの接続を確認」で診断する。PCとQRは不要。端末からAzureとApple CDNの公開ファイルを取得し、`webcredentials.apps` に検証用App IDが含まれるかをそれぞれ表示する。いずれも端末内の関連付けの承認状態を直接示すものではない。既存の `POST /api/auth/passkey/options` で得たRP IDと本人確認必須の指定を確認し、`Passkey.getImmediate` で利用可能なパスキーを調べる。端末の選択画面が出る場合がある。応答は破棄し、ログイン検証、鍵やセッションの作成、登録用QRの消費は行わない。初回登録前の「すぐに使えるパスキーがない」は想定内で、登録成功の判定には使わない。

**iOSエラーの分類。** iOS版はAPIの接続先が設定されている場合、作成・ログインの前にHTTPSとRP IDのホスト一致を確認する。P01-Hは不一致、P01-DはOSが関連付け・RP検証の失敗を明示、P01-Rは関連ドメインへの言及のみ、P01-Cはその他の設定エラー。診断番号には発生元の略号、数値、取得可能な場合は下位エラー、分類（D／R／N）を含める。OSのエラー原文や社員情報を画面や診断ログに出さない。署名・配布と自動テストは確認済み。

**検証ビルドの実機結果。** ビルド4ではAzureとApple CDNのアプリIDが一致する状態でも `AS1004-R`（P01-R）が発生した。通常ログインの `POST /api/auth/passkey/verify` と通知登録の `POST /api/notifications/device` はその後成功した。診断機能はどちらのAPIも呼ばない。原因は未確定。

**公開ソースからの次回ビルド。** 検証ホストとAppleの識別子はGit管理外の `.env.iphone` に置く。[設定例](../.env.iphone.example)の `POCKET_RP_DOMAIN`、`APNS_TEAM_ID`、`APNS_BUNDLE_ID`、`APNS_ENVIRONMENT` を自分の環境に合わせる。アプリとローカルの検証用Composeは同じ設定から関連付け先を決める。検証ビルドで公開ホストを `POCKET_PILOT_CDN_HOST` にも明示し、RP IDとHTTPS APIのホストが一致するときだけ接続診断を有効にする。署名済みIPAの照合スクリプトも同じ条件でのみ外部照会する。通常ビルドではこの診断からApple CDNへ問い合わせない。配布済みのビルド4には設定変更を反映していない。

**次回配布の案内文（実装・自動テスト済み、ビルド4には未収録）。** P01-Rでは、1Passwordなどのパスワード管理アプリを使っている場合に、一度開いてロック解除を試すよう案内する。起動状態とロック状態を個別に検証していないため、原因や事前起動の必要性は断定しない。P01-DとP01-Hでは関連付けや登録先の確認を優先する。認証や登録用QRの制約は維持する。[1PasswordのiOS自動入力の設定](https://support.1password.com/jp/ios-autofill/)

**関連付けの切り分け。** 個人Azureのゲートウェイは `iosAppIds` を使い、`/.well-known/apple-app-site-association`（AASA）をAPIやDBの起動を待たずに直接返す。ゲートウェイ自体は引き続きゼロスケールする。ブラウザで `/` または `/enroll` を開いた場合は登録手順のみを表示し、QRを消費しない。PCの社員登録Web（`apps/registration`、`/setup/`）、管理Web（`apps/web`、`/admin/`）、API（`apps/api`）の配信単位は維持する。

[署名とAASAの照合](../scripts/check-iphone-association.py)で配布IPA・Azure・Apple CDNの一致を確認。端末に反映されたかは別途確認する。メモに貼ったコードなしの `https://<検証ホスト>/enroll` を長押しし、アプリで開けるかを調べる。これは `applinks` の確認で、パスキー用の `webcredentials` の合格には実機で作成とログインが必要。端末の再取得が必要な場合は、ローカルデータへの影響を確認してから検証アプリを再インストールする。[Appleの関連付けの診断手順](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links)・[パスキーの必須設定](https://developer.apple.com/documentation/authenticationservices/supporting-passkeys)

**iPhoneの配布と合格条件。** Apple Developerで検証専用のApp IDを登録し、Associated DomainsとPush Notificationsを有効化済み。登録済みiPhone 1台向けのIPAをAd Hoc署名し、アプリ本体と11個のフレームワークの署名、組み込んだプロファイルとAzure接続先を確認した。本人がQRから旧名 Pocket の検証版0.1.0（ビルド1）をインストール済み。ビルド3、診断用のビルド4とも同じBundle IDとRP IDを維持。アプリを削除せずにビルド4を上書きする。ホーム画面で新しいアイコンと表示名を確認する。Apple DeveloperのApp IDを使う[Ad Hoc配布](https://developer.apple.com/help/account/provisioning-profiles/create-an-ad-hoc-provisioning-profile/)で、今回はApp Store Connectでの掲載用アプリ作成・審査提出・TestFlight配布を行っていない。配布用QRの有効期間は発行から24時間で、ダウンロードだけに適用する。USB接続は不要。配布署名に合わせ、APNsは `production` を使う。実機でのドメイン関連付け、画面保護、管理Webから自分宛てに発信したPushの受信、通知から詳細への遷移、管理Webへの最新版の既読反映を確認する。端末内テストやAPNs受付だけでは合格にしない。

**会社への移行。** 個人環境の検証データ、パスキーの登録情報、端末トークン、秘密鍵を持ち込まない。会社のホストに合わせてアプリを再ビルド・署名し、新しいRP IDで登録し直す。社員登録後にEntra認証・SCIM・社内VPN・社内メールの経路を遮断し、ログアウト状態からの再ログインと発信・閲覧・会話を確認する。

## 初版の使い方

| 利用場面 | できること |
| --- | --- |
| **IT障害の発生・続報・復旧** | IT部門が全社員に状況を公開する。社員は現在の状態、業務への影響、回避策、次回更新予定を確認できる。IT部門は元のお知らせに続報を追加し、同じ場所で復旧まで案内する。 |
| **ITのお知らせ・新機能** | IT部門が利用開始日、変わること、利用方法などを案内する。社員は「ITからのお知らせ」で、対応中の障害と最新の案内を確認する。 |
| **閲覧・再通知** | 表示した最新版を既読として記録し、続報を追加すると再び未読になる。管理Webでは公開前に対象人数の目安と表示内容を確認する。公開後は既読・未読と直近のPush配信状況を分けて集計し、最新版が未読の社員に再通知できる。 |
| **社員同士の連絡** | 社員が管理者に頼まずグループを作り、社員検索から同僚を追加する。メンバーはテキストを送受信し、投稿者・時刻・履歴・未読を確認する。iPhoneでは新着通知から該当グループを開く処理まで実装した。 |
| **グループの管理** | グループ作成者が管理者となり、参加者を管理する。参加後の履歴を表示する。グループ管理者による名称変更や、メンバー自身による退出もアプリから行える。 |
| **通知を受け取れないとき** | Pushを許可していない社員も、アプリを直接開けばITのお知らせとチャットを確認できる。担当者は通知先がない社員を把握する。 |

**IT部門の公式発信とチャットは、アプリ内で表示を分ける。** 発信時の対象者は保存し、通知先がない社員も集計に含める。現在は共通の通知許可を使い、公式発信とチャットの個別設定は今後の課題とする。ホームは対応中の障害と最近のお知らせを分け、検索と未読件数を表示する。障害の詳細では業務への影響、対応状況、次回更新予定と経過を確認できる。

障害の続報とチャット投稿は、サーバーへの保存後に公開する。再接続後も最新のお知らせと、保存済みのチャット履歴を取得できるようにする。

## 社員登録と利用停止

1. **初回登録。** 平時に会社PCで社員向け初回登録Webを開き、Entra IDへOIDCでサインインする。FastAPIは検証済みIDトークンの `tid`・`oid` をpi-poの社員台帳の有効な社員と照合し、短時間の登録専用セッションを発行する。PCで「登録用QRを表示する」を選ぶ。5分間有効な一回限りのQRをアプリで読み、スマホでpi-po専用パスキーを作る。QRは社員と開始元PCのセッションにひもづける。両端末の6桁の照合コードが一致したらPCで承認し、パスキーを有効化する。
2. **登録の確認。** スマホで新規ログインを試す。iPhoneでは通知を許可し、アカウント画面で通知先の登録状態を確認する。登録に失敗したら再試行できる。端末内のテスト通知では許可と表示を確認し、サーバーからのPushは管理Webから実際に発信して検証する。
3. **通常時と障害時のログイン。** pi-poが発行する短時間・一回限りのチャレンジ、RP ID、許可したorigin、端末での本人確認、社員状態を検証する。登録では公開鍵を含む応答を検証し、ログインでは保存済みの公開鍵で署名を照合する。登録・ログインとも `userVerification: required` とし、保護されたAPIでも利用資格を確認する。発報担当者は複数名を事前登録する。予備のFIDO2セキュリティキーによる復旧は受け入れ試験で確認する。[WebAuthn仕様](https://www.w3.org/TR/webauthn-3/)
4. **機種変更・紛失。** 同期済みのパスキーを復元できれば、新しい端末で利用する。予備キーの個別失効や、人事の本人確認と担当者の承認を経る再登録は今後の実装。旧キー・既存セッション・紛失端末の通知先の失効を含める。Entra停止中の再登録は、独立した本人確認手順を定めて訓練できるまでは別経路で連絡する。

会社環境の社員台帳は **人事システム → Entra ID → SCIM → pi-po DB** で同期する。初版は自社のEntra 1テナントと対象ユーザーを扱う。Entraの `objectId` をSCIMの `externalId` に割り当て、同期接続のテナントIDと初回認証で検証済みの `tid`・`oid` で同じ社員にひもづける。メール変更や再送で社員が重複しないようにする。[EntraのSCIM設定](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups)、[IDトークンの識別子](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference)

SCIMの `active=false` や削除、pi-poでの手動停止を受けたら、pi-po APIで新規ログインと既存セッションでの操作を止め、配信サービスに渡す前の通知対象から外す。チャットの送受信・履歴・新着配信にも適用する。グループからの除外や退出は該当グループだけに反映する。手動停止は同期状態と別に保存し、同期再開や `active=true` で解除しない。

**社員台帳との照合（実装済み）。** [パスキー検証](../apps/api/src/pocket/modules/identity/auth.py)では、受け取った資格情報IDから `pocket_passkeys.user_id` で `users.id` と結合し、社員に登録された公開鍵で署名を検証する。ログイン時、セッション発行時、保護APIへのアクセス時に、台帳が有効・手動停止なし・SCIM削除なしの3条件を満たすか確認する。Entraの変更が届くまではpi-poの台帳が判定基準になる。緊急時は手動停止を使う。

**社員の利用資格が変わったときの扱い。** pi-poはSCIMから受信した社員の状態で判断する。[Entraのプロビジョニング](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/how-provisioning-works)ではアプリの割り当て解除でも無効化が届くため、これだけで人事上の退職とは断定しない。

| pi-poが受け取る変更 | パスキーと復帰時の動作 |
| --- | --- |
| SCIM `active=false`（PATCH・PUT）または `DELETE` | 退職時と同じ扱いで全パスキーを恒久失効。サーバーから公開鍵を消去し、資格情報IDと失効日時を保持する。端末側の鍵を遠隔削除する処理はない。同じ社員IDが復帰しても旧鍵のログイン・再登録を拒否し、Entraで再度本人確認して新しい鍵を登録する。 |
| 管理Webの手動停止だけ | 一時停止。公開鍵は保持し、手動解除後に同じ鍵で再ログインできる。停止中にSCIM無効化・削除も届けば全鍵を恒久失効する。 |
| SCIM連携の障害・遅延 | 接続断だけで鍵を失効させない。最後に反映された台帳を使い、未反映の退職は手動停止で補う。 |

**検証と移行。** [回帰試験](../apps/api/tests/test_passkey_lifecycle_postgres.py)でPostgreSQL 17と仮想パスキーを使い、複数鍵の恒久失効、旧セッション拒否、手動解除、新規登録、署名検証直後に無効化と復帰が重なった場合の拒否を確認した。[DB移行0003](../apps/api/migrations/versions/0003_revoke_passkeys.py)は現在無効・削除済みの社員の全鍵と、復帰済みの社員で監査記録に残る最終無効化・削除以前の鍵を失効する。対象者はログインし直す。監査記録のない過去の復帰は判別できない。この失効処理だけならAPIとDBの更新で反映できる。モバイルの名称・アイコン変更は新しい署名済みアプリの配布が必要。

### Entra側の設定

初回登録の本人確認はEntra OIDCを使い、会社が許可している既存の認証方法とMFAでサインインする。パスキーはpi-poに登録し、登録後のログインはpi-poで行う。[MicrosoftのOIDC](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc)

| 設定 | 初版での扱い |
| --- | --- |
| **OIDCのアプリ登録** | 自社テナント限定で登録し、プラットフォームは **Web**。FastAPIがコールバックを受けるため、許可するリダイレクトURIに環境ごとの `https://<pi-poのドメイン>/api/entra/callback` を登録する。分離したローカル検証環境の例は `http://localhost:3300/api/entra/callback`。テナントID・クライアントIDとFastAPI用のクライアント資格情報を構成する。FastAPI はフェデレーション資格情報（FIC）、証明書、クライアントシークレットのいずれか1方式を使う。[Microsoftのアプリ登録](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app)、[リダイレクトURI](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url) |
| **会社PC・対象社員** | エンタープライズ アプリへの割り当てを検証グループから始める。会社PCに限定する場合は、初回登録のOIDCに対象アプリ向けの条件付きアクセスを適用し、準拠デバイスなど必要な条件を検証する。既存のEntra認証方法とMFAを使う。障害時のログインはpi-poのパスキーと社員台帳の利用資格で判定する。[アプリの割り当て](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/assign-user-or-group-access-portal)、[条件付きアクセス](https://learn.microsoft.com/en-us/entra/identity/conditional-access/overview) |
| **SCIMのプロビジョニング（会社環境）** | OIDCとは別に、エンタープライズ アプリのプロビジョニングで `https://<pi-poのドメイン>/scim/v2`、専用Bearerトークン、対象社員、属性マッピングを設定する。先にテストユーザーを同期し、その社員でOIDCから登録までを通す。[MicrosoftのSCIM設定](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups) |

**OIDCの実装境界。** ブラウザからFastAPIの `/api/entra/start` を開き、Entraへリダイレクトする。FastAPIが認可コードフロー（PKCE S256）のコード交換と、`state`、`nonce`、IDトークンの署名・発行者・対象・有効期限・テナントを検証する。登録画面には短時間のHttpOnly Cookieを使う。EntraのIDトークンは本人確認に使い、パスキー登録後のアプリセッションはpi-poが発行する。[MicrosoftのOIDC](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc)、[認可コードフロー](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow)

**コード交換時のクライアント認証。** FIC 方式では、API が `ENTRA_MANAGED_IDENTITY_CLIENT_ID` で指定した専用マネージド ID を使い、`api://AzureADTokenExchange/.default` 向けの短命トークンを取得する。認可コードと PKCE の `code_verifier` を送るとき、このトークンを `client_assertion` に、Web アプリの `ENTRA_CLIENT_ID` を `client_id` に指定する。Azure での FIC による初回サインインから QR 発行までの通し試験は未実施。

**証明書とシークレット。** 証明書方式では公開証明書をEntraのアプリ登録に追加する。FastAPIだけに証明書と対応するRSA秘密鍵をまとめたPEMを読み取り専用で渡し、`ENTRA_CLIENT_PEM_FILE` で指定する。トークンエンドポイント宛てに有効期間5分の `client_assertion` をPS256で署名する。個人Azureでは `entraClientPem` をAPIの `/run/entra/client.pem` にマウントする。配備テンプレートで証明書を選ぶ場合は `POCKET_ENTRA_CLIENT_PEM` を用いる。別の構成では従来の `ENTRA_CLIENT_SECRET` 方式も使える。API は複数方式の同時設定を起動時に拒否する。ローカルで署名検証と資格情報の切り替えを試験済み。個人Azureでも検証テナントでのコード交換から、社員台帳の照合とQR発行まで確認した。

**登録のやり直し。** ブラウザがHTMLを要求した場合、`/api/entra/start`・`/api/entra/callback` での認証エラーは登録用Cookieを破棄して `/setup/?error=…` に303で戻す。接続障害（`unavailable`）、本人確認の未完了（`identity`）、利用対象外（`employee`）を区別し、再試行やIT部門への問い合わせを案内する。元の認可コードや外部エラーの詳細は転送しない。APIクライアントには元のHTTPステータスとJSONを返す。

**管理権限。** IT担当のEntraオブジェクトIDは `ENTRA_ADMIN_OBJECT_IDS` で指定し、pi-poの社員台帳の管理ロールに反映する。管理Webでのログインにはpi-poのパスキーを使い、管理操作のたびにAPIがロールを確認する。

### 検証用の証明書と鍵の違い

証明書（`.cer`）には署名を確認するための公開鍵が入る。署名を作るときは、対応する秘密鍵を使う。次の4点は使う場面と保管場所が異なる。

| 使う場面 | 今回用意したもの | 何を確認するか |
| --- | --- | --- |
| **PCでの初回登録** | [Entraのクライアント証明書](https://learn.microsoft.com/en-us/entra/identity-platform/certificate-credentials)（`.cer`）を登録済み。 | pi-po APIだけが秘密鍵で署名し、Entraが登録済みの公開鍵で検証する。認可コードを交換する相手がpi-po APIであることを確認する。 |
| **iPhoneアプリの配布** | Macで公開鍵を含む[証明書署名要求（CSR）](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/)を作り、[Apple Distribution](https://developer.apple.com/help/account/certificates/certificates-overview/) の配布証明書を取得済み。 | 対応する秘密鍵はMacでアプリに署名するときだけ使う。iPhoneは署名から配布元と改ざんの有無を確認する。 |
| **インストールできる端末** | [Ad Hocプロビジョニングプロファイル](https://developer.apple.com/help/account/provisioning-profiles/create-an-ad-hoc-provisioning-profile/)（`.mobileprovision`）を作成・取得済み。 | App ID、配布証明書、許可した端末をひも付ける。今回は登録済みの本人のiPhone 1台に限定する。 |
| **Push送信** | [APNsの通知送信用秘密鍵](https://developer.apple.com/help/account/capabilities/communicate-with-apns-using-authentication-tokens/)（`.p8`）を発行済み。検証用App IDのProduction用。 | ワーカーだけにマウントし、APNsに送る認証トークンに署名する。`.p8` 自体が秘密鍵なので、アプリに同梱しない。 |

**通信と社員の本人確認。** 公開HTTPSは[Azure Container Apps標準のTLS](https://learn.microsoft.com/en-us/azure/container-apps/ingress-overview)で保護する。社員本人は初回登録時にEntra IDで確認し、登録後のログインには本人のpi-po専用パスキーを使う。秘密鍵の内容や端末識別子は資料に掲載しない。

## 障害時に使える範囲

| 障害・状態 | 継続すること |
| --- | --- |
| **Entra ID・社内VPN・社内メールの停止** | 登録済みの社員とIT部門の担当者がログアウト状態からpi-poに入り直し、公式発信・閲覧・続報・再通知・手動停止と、グループの作成・参加者追加・送受信・履歴確認を行える。新規社員の登録には平時のEntra本人確認が必要。 |
| **SCIM停止** | 最後に反映済みの社員状態で判定する。最終同期時刻と異常の表示は運用に向けて追加する。監視にはEntraのプロビジョニング状況も使う。同期停止中に判明した退職などは手動停止で反映する。通常の増分同期は約40分周期。[Microsoftの同期仕様](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups#getting-started) |
| **チャットの新着配信の停止** | 現行はポーリングで更新する。将来のリアルタイム配信機能が停止しても、履歴とチャットAPIから再取得する設計とする。 |
| **チャット専用の保存先・配信サービスの障害、またはチャットへの負荷集中** | 共通の業務DBなどが稼働していれば、IT部門の公式発信と閲覧を継続する。専用ストアや負荷分離を採用する際は、独立した障害表示と通知の処理枠を設ける。 |

上記は、該当する機能に必要なAzure上のpi-po、公開DNS、端末のインターネット接続が利用できることを前提とする。公開・閲覧・送信の完了は、pi-poが保存を確認できた時点で記録する。Azureリージョン全体の障害からの自動切り替えや、障害時のデプロイ・基盤復旧は別途設計する。

## アーキテクチャと技術標準

以下を初版の実装方針とする。現行のアプリはExpo Router、React Router Framework Mode、FastAPI、PostgreSQLで構成する。Azure環境はBicepで定義し、ローカルではDocker Composeを使う。

### 実行構成

公開ゲートウェイ、社員登録Web、管理Web、API、ワーカーを1つのContainer Apps環境に配備する。Azure DNS の公開ホスト名をゲートウェイのカスタムドメインに設定し、APIとワーカーはPostgreSQLに接続する。個人AzureでのiPhone検証ではAPIとワーカーを同じContainer Appに配置し、自動SCIMを無効にした。

```mermaid
flowchart LR
    Mobile[Expo 社員アプリ] -->|HTTPS| Gateway[公開 HTTPS ゲートウェイ]
    Browser[会社PC・管理ブラウザ] -->|HTTPS| Gateway
    Gateway -->|/setup/| Setup[社員登録Web Container App]
    Gateway -->|/admin/| Admin[管理Web Container App]
    Gateway -->|API・コールバック・SCIM| API[FastAPI Container App]
    Browser -->|初回本人確認| Entra
    API -->|OIDCのコード交換| Entra
    Entra[Entra ID] -->|SCIM| Gateway
    API -->|TLS| DB[(PostgreSQL)]
    Worker[Container Apps / ワーカー] -->|認証データ整理・配信待ち処理| DB
    Worker -->|HTTP/2| APNs[APNs]
    APNs -->|iPhone| Mobile
    Worker -.->|Android向けに今後実装| FCM[FCM]
```

| 項目 | 方針・候補 |
| --- | --- |
| **アプリ・ホスティング** | 公開HTTPSゲートウェイが `/setup/` を社員登録Web、`/admin/` を管理Web、`/api`・`/scim/v2`・`/.well-known` をFastAPIへ中継する。両WebとFastAPIは、同一のAzure Container Apps環境にある独立した内部Container App。別のワーカーが認証データの整理と、有効化時のAPNs送信を担う。APIとワーカーは最低1レプリカを維持する。[Container Apps間の通信](https://learn.microsoft.com/en-us/azure/container-apps/connect-apps)・[最小レプリカ数](https://learn.microsoft.com/en-us/azure/container-apps/scale-app) |
| **業務DB** | 初版の基準は **Azure Database for PostgreSQL Flexible Server**。台帳・利用資格、パスキー公開鍵、セッション、公式発信・閲覧、グループ権限、チャット履歴、配信待ち、監査記録を保存する。APIとワーカーは `asyncpg` からVNet内のプライベート接続とTLSを使う。申請機能でAlways Encryptedが必須になった時点で、申請データの保存先としてAzure SQL Databaseと対応ドライバーを検証する。[PostgreSQLのプライベート接続](https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-private) |
| **チャット履歴・新着配信** | 初版はPostgreSQLを基準とし、履歴はカーソルで取得する。負荷試験で公式発信とチャットの応答時間を測り、履歴を分離する場合の第一検証候補を **Azure Cosmos DB for NoSQL** とする。リアルタイム配信を追加する場合は **Azure Web PubSub** を候補にし、イベントを受けたクライアントが認可済みのpi-po APIから本文を取得する。利用停止やメンバー除外時の配信権限も確認する。[Cosmos DBのパーティション](https://learn.microsoft.com/en-us/azure/cosmos-db/partitioning)・[Web PubSubの権限管理](https://learn.microsoft.com/en-us/azure/azure-web-pubsub/concept-service-internals) |
| **Push・配信待ち** | アプリは `expo-notifications` でiPhoneの端末トークンを取得する。APIは公開と配信待ちを同じDBトランザクションで保存し、ワーカーがAPNsへ直接送信する。Android用のFCMは次段階で実装する。負荷や配信遅延に応じてAzure Service Busを検討する。[Expoの直接配信](https://docs.expo.dev/push-notifications/sending-notifications-custom/) |
| **SCIM** | FastAPIで `/scim/v2` を提供する。ローカル環境では既存のUser登録・検索・更新・停止とデータ形式を引き継ぐ。初版はEntra 1テナントのUser同期を対象とし、属性マッピングと既存アカウントへのひも付けを検証テナントで確認する。[MicrosoftのSCIM実装ガイド](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups) |
| **監視・配布・復元** | イメージはAzure Container Registry、シークレットの原本はAzure Key Vault。BicepはLog Analyticsへのログ連携を定義する。Application InsightsとSCIM・配信滞留の監視は今後構成する。DBの自動バックアップと時点復元を使い、実運用ではリージョンと予算に応じてゾーン冗長を検討する。iOSはApp Storeの非掲載配布、管理外AndroidはGoogle Playを候補とする。[Container Appsの信頼性](https://learn.microsoft.com/en-us/azure/container-apps/disaster-recovery)、[Appleの非掲載配布](https://developer.apple.com/support/unlisted-app-distribution/)、[Expoのストア提出](https://docs.expo.dev/deploy/submit-to-app-stores/) |

### iPhoneのPush配信

**通知アイコンの検証（ビルド4）。** iPhoneの通知テストで旧Pocketのアイコンが表示されたとの報告があった。ビルド4の配布ページから参照されるAzure上のIPAと手元の署名済みIPAはSHA-256が一致し、内蔵のアイコン（1024×1024）は[pi-poの原画](brand/pi-po-icon.png)と全画素が一致した。端末内テストとAPNs送信のどちらにも画像指定はなく、[iOSがアプリアイコンを表示する](https://developer.apple.com/design/human-interface-guidelines/notifications/)。旧表示の原因は未確定。

**再確認の手順。** ホーム画面のアイコンを確認し、通知センターに残ったpi-poの通知を消す。iPhoneを再起動後、アカウントの「端末内でテスト通知を表示」と、管理Webから自分宛てに送るPushのアイコンをそれぞれ確認する。端末内テストはAPNsを通らないため、管理Webからの配信と受信は別に記録する。

**通知先は当面、社員1人につきiPhone 1台。** ログイン後、アプリが前面に戻ったときやトークン更新時に通知先を同期する。最新の登録が優先され、旧端末の配信待ちを取り消す。通信エラーだけで既存の登録を消さない。

| 操作 | アプリとFastAPIの契約 |
| --- | --- |
| 登録・更新 | pi-poアプリのBearerセッションで `POST /api/notifications/device` に `{"platform":"ios","token":"<APNs端末トークンの16進表現>"}` を送る。応答は `{"ok":true,"configured":true}`。配信が無効なときは `configured:false` で、トークンは保存しない。 |
| 解除 | 通知拒否を検知したら同じパスへ本文なしの `DELETE` を送る。明示的なログアウトがサーバーに届いた場合も、該当セッションの通知先と配信待ちを解除する。セッションの自然失効だけでは通知先を削除しない。SCIM停止・削除や手動停止では社員の通知先を削除する。 |

1. **設定。** APIとワーカーで `APNS_ENABLED`、`APNS_ENVIRONMENT`（`sandbox` または `production`）、`APNS_BUNDLE_ID` を合わせる。既定は無効で、デモモードとの併用はできない。ワーカーだけに `APNS_TEAM_ID`、`APNS_KEY_ID` と読み取り専用の `.p8` のパス `APNS_KEY_FILE` を渡す。個人Azureでは `apns.keyPem` をワーカーの `/run/apns/key.p8` にマウントする。Ad Hoc・TestFlightの配布署名は `production`、開発署名は `sandbox` に合わせる。APNsにはES256で署名したプロバイダートークンとHTTP/2を使う。
2. **送信。** 初報・続報・復旧・一般のお知らせ、再通知、チャットを対象に、ワーカーは公式発信を優先して1件ずつ60秒間確保する。送信直前に利用資格、通知先、最新版や再通知対象の条件、チャットでは参加状態と未読を再確認する。ロック画面には定型文だけを表示し、遷移用の `body` には種別と `alertId` または `groupId` だけを載せる。社員名、グループ名、件名、本文を送らない。
3. **再試行と限界。** 一時的なエラーは間隔を延ばし、初回を含め最大5回試す。無効になった端末トークンは削除する。配信IDを再利用して重複を抑えるが、通信断の際の重複や配信漏れはあり得る。送信処理に入った通知やAPNs受付後の通知は取り消しを保証できない。
4. **管理Webの表示。** 社員ごとの直近の状態を送信待ち（`queued`）、APNs受付済み（`sent`）、送信失敗（`failed`）、通知先なし（`no_destination`）、Push配信未設定（`not_configured`）、送信停止（`cancelled`）として集計する。**APNs受付済みからは端末到着も閲覧も判定できない。** 最新版の既読はアプリで開いたときに別途記録する。

### リポジトリとバックエンドの構成

```text
apps/
  mobile/                    # Expo iOS・Android、社員向けWebプレビュー
  registration/              # 社員向け初回登録Web
  web/                       # IT部門の管理Web
  api/
    pyproject.toml
    uv.lock
    .python-version
    migrations/              # AlembicによるPostgreSQLスキーマの履歴
    tests/                   # 業務ルール、PostgreSQL、HTTP契約
    src/pocket/
      main.py                # FastAPI起動、接続プール、依存関係の組み立て
      migrate.py             # Alembicの移行用Job
      pilot.py               # 個人Azureでの初回だけ、本人の台帳とDBロールを作成
      platform/              # 共通の設定、DB接続、ログ、HTTPエラー処理
      modules/
        identity/            # 社員台帳、Entra・SCIM、パスキー、利用資格
        announcements/       # IT部門の発信、続報、閲覧
        chat/                # グループ、参加権限、会話と履歴
        notifications/       # 端末の配信先、配信待ち、ワーカー
packages/
  api-client/                # OpenAPIから生成した型と共通HTTPクライアント
  design-tokens/             # 色、文字、余白の共通値
azure.yaml                   # azd が読むプロジェクト設定
params/                      # 入力例とJSON Schema
infra/
  main.bicep                 # 新規構築のサービス用RG作成と段階配備
  main.bicepparam            # .local の入力と実行時の環境変数を受け渡す
  config/                    # dev・stg・prod の環境設定と capacity/ のサイズ定義
  modules/foundation.bicep   # VNet、PostgreSQL、ACR、Container Apps環境を用意
  modules/container-apps/    # Container Apps環境、公開ゲートウェイ・両Web・API・ワーカー・DB移行Job
  bicep/pilot-foundation.bicep # 個人用の一時基盤
  bicep/pilot.bicep          # 個人用の4アプリと移行用Job
  nginx/                     # 公開ゲートウェイと各Webの静的配信
Dockerfile                   # API・ゲートウェイ・各Webの個別ターゲット
docs/
package.json                 # pnpmのバージョンを固定
pnpm-workspace.yaml
pnpm-lock.yaml
compose.yaml
compose.iphone.yaml          # Mac内での動作確認専用。外部公開しない
```

バックエンドは、業務機能ごとにモジュールを置くDDDライトの構成にする。`api.py` はHTTPと入出力の変換、`schemas.py` はAPIの型、`service.py` はユースケースとトランザクション、`repository.py` はSQLを担当する。ファイルは必要になったものから置く。復旧状態の遷移など独立してテストしたいルールは `domain.py` に純粋なPythonで書く。機能横断の操作は相手のサービスを呼び出す。利用停止とセッション失効、発信と配信待ちの登録は、それぞれ同じDBトランザクションで行う。

JavaScriptはルートの **pnpm workspace** で `apps/mobile`、`apps/registration`、`apps/web`、`packages/*` を管理する。`package.json` の `packageManager` でpnpmのバージョンを固定し、一つの `pnpm-lock.yaml` を使う。CIとコンテナでは `pnpm install --frozen-lockfile` を使う。TypeScriptの`strict`、ESLint、Prettierを基準にする。Pythonは `apps/api` のuvプロジェクトとして管理する。[pnpm workspace](https://pnpm.io/workspaces)・[pnpm install](https://pnpm.io/cli/install)・[Expoのモノレポ対応](https://docs.expo.dev/guides/monorepos/)

### フロントエンド共通のステート管理

- **グローバルなクライアント状態は、社員アプリと管理WebでZustandを使う。** ストアはアプリごとに持つ。社員登録WebのQRや登録確定の操作状態は画面内で管理する。ネイティブのセッショントークンはSecureStore、Expo Webプレビューではタブ単位のsessionStorage、管理WebではAPI発行のHttpOnly Cookieを使う。[Zustand](https://github.com/pmndrs/zustand)
- **サーバーのデータはTanStack Queryで管理する。** お知らせ、閲覧状況、チャット、社員台帳を画面間で共有し、ログアウトや利用停止時はユーザーにひもづくキャッシュとクライアント状態をリセットする。画面内の一時的な状態はReact、フォームの編集状態はReact Hook Formで管理する。[TanStack Queryの概要](https://tanstack.com/query/latest/docs/framework/react/overview)

### FastAPIの標準

| 項目 | 採用する標準 |
| --- | --- |
| 実行環境・依存関係 | **Python 3.13、FastAPI、Uvicorn、uv**。`pyproject.toml` と `uv.lock` を正本とし、CI・イメージ作成では `uv sync --locked` を使う。実行イメージは `--no-dev` で同期する。[uvとDocker](https://docs.astral.sh/uv/guides/integration/docker/) |
| 設定 | **Pydantic Settings**の `BaseSettings` で起動時に環境変数を検証する。ローカルでは `.env`、AzureではContainer Appsの設定とシークレットを使う。機密値は `SecretStr` などで扱い、ログに含めない。[Settings Management](https://docs.pydantic.dev/latest/concepts/pydantic_settings/) |
| 入出力とAPI契約 | **Pydantic v2**でリクエストとレスポンスを定義し、FastAPIからOpenAPIを出す。既存の `/api` とJSONのキャメルケースを基準に互換性を保つ。業務ルール・権限はサーバーで判定する。APIエラーには既存の `error` に加えて `code` と `requestId` を持たせ、SCIMのエラーはSCIM仕様の形式で返す。[FastAPIのレスポンスモデル](https://fastapi.tiangolo.com/tutorial/response-model/) |
| フロントとの共有 | **`openapi-typescript` と `openapi-fetch`** を `packages/api-client` で使う。認証の取り扱いは各アプリで設定し、社員アプリはBearer、社員登録Webと管理WebはそれぞれのHttpOnly Cookieを使う。CIでOpenAPIと生成済みの型の一致を確認する。[OpenAPI TypeScript](https://openapi-ts.dev/introduction) |
| DB変更 | SQLは `asyncpg` を使って実行し、変更履歴は **Alembic** で管理する。既存ボリュームではスキーマを照合して初期版を記録し、以後はリリース時にContainer Apps Jobでマイグレーションを一度実行する。アプリのDB接続ロールと移行用ロールを分ける。[Alembicのマイグレーション](https://alembic.sqlalchemy.org/en/latest/tutorial.html)・[Container Apps Jobs](https://learn.microsoft.com/en-us/azure/container-apps/jobs) |
| ログと監視 | **structlog**で標準出力にJSONを出す。`request_id`、ルートパターン、HTTPステータス、処理時間を揃え、URLのクエリ、認証情報、SCIM・告知・チャットの本文は含めない。発信や利用停止などの操作はDBの監査記録に残す。livenessはプロセス、readinessはDB接続まで確認する。[structlogのリクエストコンテキスト](https://www.structlog.org/en/stable/contextvars.html)・[Container Appsのヘルスプローブ](https://learn.microsoft.com/en-us/azure/container-apps/health-probes) |
| 開発とテスト | **Ruff**でlinter・formatter、**Pyright**で型検査、**pytest＋HTTPX**でHTTPテストを行う。PostgreSQLを使う統合テストで、利用停止、同時リクエスト、再送、旧スキーマからの更新を確認する。 |

### 社員アプリの標準

| 項目 | 採用する標準 |
| --- | --- |
| フレームワークと画面遷移 | **Expo＋React Native＋TypeScript＋Expo Router**。QR登録や通知から詳細を開くルートを定義し、アプリが閉じている場合と起動済みの場合の両方を確認する。ネイティブのパスキー・通知は署名済みアプリで試験する。個人検証はAd Hoc、必要に応じてTestFlightを使う。[Expo Router](https://docs.expo.dev/router/introduction/)・[Expo開発ビルド](https://docs.expo.dev/develop/development-builds/introduction/) |
| i18n | **`expo-localization`＋`i18next`／`react-i18next`**。初版のUIは日本語とし、辞書はアプリに同梱する。対応言語を増やす場合は端末の設定を採用し、日本語にフォールバックする。日時は`Intl`で表示する。発信本文はIT部門が入力した文面を表示する。[Expoのローカライズ](https://docs.expo.dev/guides/localization/)・[React Nativeでのreact-i18next](https://www.i18next.com/react/react-native) |
| ステート管理 | **Zustand＋TanStack Query**を初版から組み込む。フォアグラウンド復帰・再接続時に再取得し、公式発信とチャットの取得エラーは個別に扱う。[TanStack QueryとReact Native](https://tanstack.com/query/latest/docs/framework/react/react-native) |
| バリデーション | 複数項目のフォームは **React Hook Form＋Zod**。入力した場でエラーを案内し、送信時はFastAPIのPydanticと業務ルールで検証する。APIのデータ型は共通クライアントで使う。[React Hook Form Resolvers](https://github.com/react-hook-form/resolvers) |
| UI | **React Nativeの標準コンポーネント＋`StyleSheet`** をベースに、色・文字・余白と `Button`、`TextField`、`NoticeStatus` などを共通化する。障害状態は色と文言の両方で伝える。文字サイズ設定、VoiceOver・TalkBack、キーボードに対応し、チャット履歴は `FlatList` で描画する。Material 3の部品がまとまって必要になった場合はReact Native Paperを評価する。[React Nativeのスタイル](https://reactnative.dev/docs/style)・[アクセシビリティ](https://reactnative.dev/docs/accessibility)・[React Native Paperのテーマ](https://oss.callstack.com/react-native-paper/docs/guides/theming) |
| テスト | **`jest-expo`＋React Native Testing Library**で画面の動作を確認する。Maestroで主要な画面遷移を確認し、パスキー・QR・Pushは署名済みのiOSとAndroid端末で検証する。[Expoの単体テスト](https://docs.expo.dev/develop/unit-testing/)・[MaestroによるE2E](https://docs.expo.dev/tutorial/cicd/e2e-tests/) |

### 社員向け初回登録WebとIT部門の管理Web

**社員向け初回登録WebとIT部門の管理Webを、個別にビルド・デプロイする。** 両Webに **React RouterのFramework Mode＋Vite＋React DOM／TypeScript** を使い、ルート・画面・認証セッションを分ける。APIクライアントとデザイントークンは社員アプリと共有する。両WebのフォームにはReact Hook Form、サーバーデータにはTanStack Queryを使う。管理Webではフォーム検証にZod、グローバル状態にZustand、スタイルの一部にCSS Modulesを使う。[React Routerのルートモジュール](https://reactrouter.com/start/framework/route-module)

| 画面 | 用途とアクセス制御 |
| --- | --- |
| **社員向け初回登録Web `/setup/`** | `apps/registration`。会社PCでのEntra OIDC本人確認、スマホでのQR読み取り、PCでの照合コード確認と確定を3段階で案内する。登録専用セッションを使う。日常のお知らせ・チャットはネイティブの社員アプリで開く。 |
| **管理Web `/admin/`** | `apps/web`。IT担当者がpi-poのパスキーでサインインし、初報・続報のプレビュー、発信・既読と配信状況の集計、未読者への再通知、社員管理を行う。管理操作はFastAPIがIT担当者の権限を確認する。 |
| **Expo Web** | ローカル開発・検証用のモバイルプレビュー。Windows 上の FastAPI でも `/groups/test` や `/notices/test` のような詳細 URL に Expo Web の `index.html` を返す。Azure では `POCKET_MOBILE_PREVIEW=false` を設定し、社員向け Web は `/setup/` で初回登録を提供する。[Expo の Web 対応](https://docs.expo.dev/workflow/web/) |

WebはそれぞれのSPA（`ssr: false`）の `index.html` と静的アセットを個別のイメージに収める。アセットの公開パスは社員登録Webが `/pocket-setup-assets/`、管理Webが `/pocket-web-assets/`。OIDCコールバックはFastAPIが受けて `/setup/` に戻す。旧 `/admin/register` と `/admin/?enroll=1` はゲートウェイが `/setup/` に転送する。存在しない静的アセットは404を返す。社員登録、管理者ログイン、発信から閲覧・既読集計までをブラウザで確認する。[React RouterのSPAガイド](https://reactrouter.com/how-to/spa)

公開ゲートウェイで固定のHTTPSオリジンを提供する。両WebからAPIを同一オリジンで呼び、管理Webとネイティブアプリのパスキーは共通のRP IDで検証する。サーバーは登録専用Cookieとpi-poのログイン用Cookieを用途ごとに検証し、管理操作ではIT担当の権限も確認する。[WebAuthnのRP ID](https://www.w3.org/TR/webauthn-3/#relying-party-identifier)

### 個人スマホの情報持ち出し対策

**端末管理なしで、pi-po内の持ち出し経路は減らせる。完全防止はできない。** 別端末のカメラによる撮影など、pi-poの外にある取得手段も考慮し、配信は全社員向けIT連絡と一般業務のテキスト連絡に絞る。障害通知には業務影響・回避策・復旧状況を載せ、顧客情報・人事情報・機密資料は許可された既存の社内経路で扱う。個人スマホ向けチャットでは機密の投稿を禁止し、添付やエクスポートを提供しない。

**このページのiPhoneは、会社のMDM（モバイルデバイス管理）に登録していない個人所有のiPhoneを指す。** MDMは会社が設定・制限を端末に配布する仕組みで、Intuneの端末管理はその一例。pi-poはその端末ポリシーを前提にせず、アプリの画面だけを保護する。[Appleの端末管理](https://support.apple.com/guide/deployment/intro-to-device-management-depc0aadd3fe/web)・[iPhoneの端末管理ポリシー](https://support.apple.com/guide/deployment/restrictions-for-iphone-and-ipad-dep0f7dd3d8/web)

| 経路 | 結論 | 初版の設計案 |
| --- | --- | --- |
| **Androidのスクリーンショット・録画** | **pi-po実装済み。実機未検証** | Expo公式の `expo-screen-capture` が使うOSの `FLAG_SECURE` を、pi-poのネイティブアプリ起動時に有効にする。標準のスクリーンショット・録画と非セキュア画面への表示が対象。[Android FLAG_SECURE](https://developer.android.com/reference/android/view/WindowManager.LayoutParams#FLAG_SECURE)・[Expo SDK 58の公式仕様](https://docs.expo.dev/versions/v58.0.0/sdk/screen-capture/) |
| **iPhoneのスクリーンショット・録画** | **pi-po実装済み。実機未検証** | Expo公式ではスクリーンショットの防止にiOS 13以降、録画の防止にiOS 11以降が対応。pi-poのネイティブアプリ起動時に有効にし、会社のMDMに登録していない個人所有iPhoneで試験する。[Expo SDK 58の公式仕様](https://docs.expo.dev/versions/v58.0.0/sdk/screen-capture/) |
| **本文の端末保存・共有** | **本文はメモリで扱う。iOSのアプリ切替画面の保護は実装済み・実機未検証** | ログアウト・失効時にQueryキャッシュを消去し、API応答に `Cache-Control: no-store` を付ける。業務本文の添付・エクスポート機能は未提供。iOSは `enableAppSwitcherProtectionAsync` でアプリ切替時に画面をぼかす。ロック画面のPushには業務本文を載せない。 |
| **コピー・ペースト** | **表示本文の選択抑止は実装済み・実機未検証** | お知らせとチャットの表示本文に `selectable={false}` を設定し、標準の文字選択からのコピーを抑止する。チャット入力欄への貼り付けの方針は別途決める。[React Nativeの選択設定](https://reactnative.dev/docs/text#selectable) |

画面キャプチャ保護はiOS・Androidのネイティブ版で起動時に有効にし、保護が有効になるまで社員画面を表示しない。保護の開始に失敗した場合は再試行できる。署名済みのpi-poをMDM登録していない実機で起動し、標準のスクリーンショットと画面録画の表示結果を確認する。アプリの表示本文の選択抑止は、端末全体のクリップボード制御には及ばない。個人スマホに配信する本文の範囲は運用でも制限する。PC向けWebは登録・管理の各権限に応じた機能に限り、退職・停止時はpi-poが以後のAPIアクセスを遮断する。

発信と利用停止は監査記録に残し、閲覧は社員ごとの既読として記録する。監査記録は本人・時刻・対象IDを使う。提供開始前に、お知らせの分類、チャットの利用ルール、監査の閲覧権限・保持期間を決める。

### AzureとBicep

#### 個人AzureでのiPhone検証に使った構成

[配備手順とパラメーター](../infra/bicep/README.md)に従い、共用ACRとは別の専用リソースグループに増分モードで適用する。

1. **基盤。** [pilot-foundation.bicep](../infra/bicep/pilot-foundation.bicep) でVNet、プライベートDNS、公開接続なしのAzure Database for PostgreSQL 17（B1ms、32 GiB、HAなし）、Container Apps環境、マネージドIDを用意する。共用ACRの対象4リポジトリの `content/read` に絞ったトークンを `registryToken` として使う。環境の撤去時に専用トークンを失効させる。アプリやDBは自動撤去されず、固定IP、ロードバランサー、ストレージ等の課金も続く。
2. **初回のDB移行と本人の台帳。** [pilot.bicep](../infra/bicep/pilot.bicep) を `deployApps=false` で適用し、移行用Jobを手動で1回実行する。初回のみ `pilotRuntimePassword` に実行用ロールのパスワードを指定し、`entraAdminObjectIds` には本人のオブジェクトIDだけを設定する。[初期化処理](../apps/api/src/pocket/pilot.py) が移行時に `pocket_runtime` と本人の台帳を作成する。空の台帳か同じ有効な1名だけを許可し、停止済みアカウントを復活させない。HTTPによる登録経路は設けない。`scimToken` を省略し、個人環境のSCIM APIは503とする。
3. **アプリ。** 公開入口はContainer Apps上のNGINX。単一のHTTPSホストで `/setup/` は社員登録Web、`/admin/` は管理Web、`/api/`・`/scim/v2/`・`/.well-known/` はFastAPIに振り分ける。Azure Application Gatewayは使わない。移行成功後、`pilotRuntimePassword` を外し、`deployApps=true` にして再適用。API、社員登録Web、管理Web、ゲートウェイの4アプリをConsumptionで各0〜1レプリカとする。ワーカーはAPIと同じレプリカで動く。0台の間は保留中の送信・再試行も停止する。移行用と実行用のDB接続を分け、TLSの `verify-full` を使う。デモとExpo Webプレビューは無効とする。
4. **iPhoneへの配布。** AzureのゲートウェイとApple CDNの両方で、関連付けファイルの `webcredentials.apps` が署名したアプリの識別子と一致した。[pilot-download.bicep](../infra/bicep/pilot-download.bicep) で作成した非公開Blobに、Ad Hoc署名済みIPA、配布マニフェスト、インストールページを保存。各ファイルで匿名取得の拒否と24時間限定の読み取り専用HTTPSリンクでの内容一致を確認し、配布用QRを発行した。期限内はリンクを知る人がダウンロードできるため、本人以外に共有しない。配布用QRはiPhoneの標準カメラ、PCの初回登録用QRはpi-poアプリで読み取る。
5. **撤去。** 確認後すぐに、検証用DNS・資格情報と専用のACRトークン・スコープマップを整理し、対象を確認して専用リソースグループを削除する。共用ACRは残す。Azure管理のリソースグループを直接変更せず、撤去後に残存リソースを確認する。

#### Container Appsへの配備

最初に [Azure パブリック DNS](setup/00-public-dns.md) の既存ゾーンを選ぶか子ゾーンを委任し、公開ホスト名を決める。次にアプリの配備先のサブスクリプションとリージョンを選ぶ。`params/<profile>.example.json` を `.local/<環境名>/params.local.json` にコピーし、`publicHostname` と配備先固有の値を記入する。記入欄と各段階の必須値は[入力スキーマ](../params/params.schema.json)に定める。秘密値は実行時の環境変数で渡す。

新規の dev・stg・prod は `schemaVersion: 2` の入力を使う。`foundation` でサービス用 RG `rg-<environmentName>-<productName>-svc` を作り、通常のリソース名には `<environmentName>-<productName>` の接頭辞を付ける。専用 VNet の CIDR は `network.addressSpaces` に、Container Apps と PostgreSQL のサブネットは `network.subnetPrefixes.containers` と `network.subnetPrefixes.postgres` に指定する。以後の段階は同じ RG に配備する。既存の v1 環境は従来の RG 名・接頭辞・ネットワーク入力を引き継ぐ。

Container Apps の各段階には `azd up` を使う。配備前に入力を検証し、`foundation` では azd とローカル入力の対象サブスクリプションを照合する。v1・v2 ともに、基盤が使う7つの Azure リソースプロバイダーを確認し、未登録分を Azure CLI で登録する。全件が `Registered` になるのを最長30分待ち、確認してから Bicep を適用する。[構築手順と登録に必要な権限](setup/01-prerequisites.md)

v2 の `foundation` は API の OIDC 認証専用にユーザー割り当てマネージド ID（UAMI）を作成する。名前は `id-<environmentName>-<productName>-api-oidc`。ACR からイメージを取得する ID とは分け、専用 ID には Azure ロールを付与しない。既存の v2 基盤には同じ [Bicep モジュール](../infra/modules/services/api-oidc-identity.bicep) を単独で増分配備できる。

イメージを ACR に格納し、`gateway` で取得した既定 FQDN を CNAME の宛先に、所有権確認 ID を TXT に登録する。Container Apps のマネージド証明書を関連付け、その ID を `customDomainCertificateId` に保存する。公開ホストで HTTPS を確認し、Entra の戻り先、WebAuthn の RP ID、モバイルアプリの接続先をそのホストに揃える。`migration` で作成した DB 移行ジョブを手動で実行し、成功を確認してから `apps` を適用する。[ゲートウェイの手順](setup/02-gateway.md)・[azd ワークフロー](../azure.yaml)

dev・stg・prod は同じアプリ構成と配備手順を使い、入力の `configFile` で[公開環境設定](../infra/config/)を選ぶ。その `capacityProfile` がSKUとリソースサイズを決める。容量設定は命名に使う `environmentName` と独立して選べる。devの初期値は登録者が最大100人程度の利用を想定し、Consumptionの公開ゲートウェイ、社員登録Web、管理Web、APIをそれぞれ1〜2レプリカ、ワーカーを1レプリカ固定とする。DB移行ジョブは移行時に手動実行する。[環境別のサイズ定義](../infra/config/capacity/)・[配備先の準備](setup/01-prerequisites.md)

環境の標準ingressプロキシはAzureが管理し、アプリとは独立してスケールする。devの配備後に、無通信時間を置いて各アプリのレプリカ数を確認し、公開ホストの `/_pocket/gateway-health`、`/setup/`、`/admin/`、`/health/ready` の初回応答を調べる。最後の経路ではAPIからDBまでの疎通を確認する。dev の公開 DNS 委任・証明書発行・HTTPS 疎通、無通信後の応答と同時アクセス時の性能は未検証。[環境のingress](https://learn.microsoft.com/azure/container-apps/ingress-environment-configuration)

**障害試験。** Entraや社内ネットワークへの経路を切り、登録済み社員とIT部門が新しくログインして読み書きできることを確認する。既存のDB接続を切った後も試す。再起動・増設までを保証範囲に含める場合は、ACRからのイメージ取得とシークレット解決も合わせて試す。[コンテナのマネージドIDによるイメージ取得](https://learn.microsoft.com/en-us/azure/container-apps/managed-identity-image-pull)

### 配備とリリース

- **配備単位。** 公開ゲートウェイ、社員登録Web、管理Web、APIを別々のイメージとしてACRに登録し、使用するダイジェストを固定する。ワーカーとDB移行ジョブはAPIと同じイメージを使う。
- **認証と台帳同期。** Azureと同一テナントで単一テナントのWebアプリを登録し、ゲートウェイの公開ホストを使ってOIDCの戻り先を設定する。FIC を使う場合は、専用 UAMI の `principalId` を Entra に Subject として登録する。v2 の `apps` では `apiOidcIdentityId`（リソース ID）と `apiOidcClientId`（UAMI のクライアント ID）を両方指定し、専用 UAMI を API だけに割り当てる。ACR のイメージ取得には引き続き `registryIdentityId` を使う。API起動後に専用Bearerで[SCIMを設定](setup/05-provisioning.md)し、検証ユーザーを同期してから初回SSO・パスキー登録を確認する。SCIMのフェデレーションには別途実装が必要。この構成での配備・通し試験は未実施。[Microsoft Entra IDの設定](setup/03-entra.md)
- **ビルドと検証。** Git フックを有効にしたクローンでは、push 前の機微情報チェックに合格し、送信する更新があれば `pnpm verify` を実行する。テストが失敗すると push を中断する。手動で起動する `pi-po CI` は、API の Ruff・Pyright・pytest、OpenAPI の生成型、フロントエンドの lint・型チェックとモバイルの Jest、Bicep テンプレートとパラメーターファイルのコンパイルを実行する。Docker Compose のビルド、スモークテストと両 Web の個別置換も確認する。インフラを適用する前に Bicep の `what-if` で対象リソースと差分を確認する。[ローカルテストの手順](local-tests.md)・[手動 CI](../.github/workflows/ci.yml)・[Bicep の what-if](https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/deploy-what-if)
- **機微情報の検査。** Git フックがステージ内容・コミット情報・履歴を検査する。GitHub Actions の `Public data check` は PR と push で自動実行し、公式 `main` へのマージに必須のステータスチェックはこの1件とする。対象の `main` コミットがこの検査に合格し、ローカルで公式履歴の検査を終えたら、発行権限を持つ人が規則の版を含む注釈付きタグを発行する。以後はこのタグから検査済みの範囲を特定する。[機微情報チェックと監査タグ](public-data-check.md)
- **DB移行。** 配備先でリリースを直列化し、Alembicを専用のContainer Apps Jobで一度実行してから新リビジョンへ切り替える。スキーマの追加、利用するコードへの切り替え、旧項目の削除を別リリースに分け、切り戻し期間は新旧リビジョンの読み書きを成立させる。DBの復元はデータ障害時の復旧手順として扱う。[Container Apps Jobs](https://learn.microsoft.com/en-us/azure/container-apps/jobs)
- **WebとAPIのリリース。** 社員登録Web、管理Web、公開ゲートウェイ、APIごとにリビジョンを作る。対象アプリの新リビジョンを検証し、そのアプリのトラフィックを切り替える。監視期間中は旧リビジョンを保持し、異常時は対象アプリのトラフィックを旧リビジョンへ戻す。WebのHTMLは毎回再検証し、ハッシュ付きアセットはキャッシュする。[Container AppsのBlue/Greenデプロイ](https://learn.microsoft.com/en-us/azure/container-apps/blue-green-deployment)・[Viteのビルド後の読込エラー対策](https://vite.dev/guide/build.html#load-error-handling)
- **配備テンプレートの資格情報。** `POCKET_ENTRA_CLIENT_PEM` はAPIだけに、`POCKET_APNS_KEY_PEM` はワーカーだけにマウントする。APIとワーカーでAPNsの有効状態・環境・Bundle IDを揃える。SCIMの専用トークンやDBの接続URIを環境別に保護し、機密値が入ったパラメーターの生成物を共有しない。
- **ワーカー。** 別のContainer Appとして稼働し、期限切れの認証データを整理し、配信有効時にはAPNsに送信する。処理中のメッセージを再取得した際は配信IDで重複を抑える。切り替え後はAPIのエラー率、パスキーログイン、配信待ち件数を確認する。
- **モバイル配布計画。** EAS Build／SubmitでiOS・Androidを個別に署名・配布する。TestFlight／Google Play内部テストで署名したビルドを実機検証する。モバイルは更新時期が社員ごとに異なるため、旧版が利用される間はAPI互換を維持する。ネイティブ変更は新しい署名済みビルドで配布する。EAS Updateを使う場合は、同じ `runtimeVersion` に互換のあるJSとアセットを対象とし、更新配信先に接続できなくても同梱版または取得済みの版で起動できるようにする。[Expoのストア提出](https://docs.expo.dev/deploy/submit-to-app-stores/)・[Expoのランタイム互換性](https://docs.expo.dev/eas-update/runtime-versions/)・[Expo Updateの起動時の動作](https://docs.expo.dev/eas-update/how-it-works/)
- **モバイル更新時の復旧。** ストアのアップデートを段階配信中に問題が出た場合は配信を止め、更新済みの端末には修正版を配布する。EAS Updateで配信した変更は、該当の `runtimeVersion` で以前の更新または同梱版へ戻す。[Appleの段階的リリース](https://developer.apple.com/help/app-store-connect/update-your-app/release-a-version-update-in-phases/)・[Google Playの段階的公開](https://support.google.com/googleplay/android-developer/answer/6346149?hl=ja)・[Expo Updateのロールバック](https://docs.expo.dev/eas-update/rollbacks/)

### パスキーの採用判断

アプリはExpoのネイティブビルドでOS標準のパスキーAPIを呼び、セッション情報を `expo-secure-store` で保護する。配布用のRP IDには長期管理できるpi-poの公開ドメインを使う。iOSはAASAとAssociated Domains、AndroidはDigital Asset Linksでアプリを関連付ける。Androidは配布用と開発用の署名を区別し、配布時には配布用アプリのoriginを検証する。[Expoのネイティブ機能](https://docs.expo.dev/workflow/customizing/)、[SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/)、[Appleのパスキー](https://developer.apple.com/documentation/authenticationservices/supporting-passkeys)、[Androidのパスキー](https://developer.android.com/identity/passkeys/architecture)

- **アプリは `react-native-passkey`（f-23、単数形）3.7.0を採用。** iOS用のエラー分類は [pnpmのパッチ](../patches/react-native-passkey@3.7.0.patch) で適用する。コンテナでも依存関係の取得前に `patches/` をコピーする。iOS・Androidで署名した開発ビルドと配布用ビルドで、登録・再認証・失効を検証する。[リリース](https://github.com/f-23/react-native-passkey/releases/tag/v3.7.0)
- **比較候補は `react-native-passkeys`（peterferguson、複数形）。** OS標準に近いAPIを提供するExpo Module。iOSのパスコードのみの端末での動作と、上流のAndroid依存関係を確認する。必要であればSwift/Kotlinで薄いExpo Moduleを作る。[ライブラリ](https://github.com/peterferguson/react-native-passkeys)、[iOS実装](https://github.com/peterferguson/react-native-passkeys/blob/main/ios/ReactNativePasskeysModule.swift)、[Androidの依存関係](https://github.com/peterferguson/react-native-passkeys/blob/main/android/build.gradle)
- **APIはPythonの `webauthn` を使う。** 登録応答のチャレンジと本人確認結果を検証し、公開鍵をpi-poのDBに保存する。ログインでは認証応答の署名とチャレンジ、社員の利用資格を検証する。Expo側はOSのパスキーAPIを呼び、結果をpi-po APIへ送る。[Python WebAuthnライブラリ](https://pypi.org/project/webauthn/)

### Azure内部でのEntra依存

利用者のログインと、pi-poからAzureサービスへの認証を分けて確認する。ITのお知らせの公開・閲覧とチャットに必要な稼働経路は、既存の構成でEntraから新規トークンを取得できない場合も検証する。DBは社内ポリシーが許す場合に低権限の専用ユーザーとDB固有の認証を使い、実行時に必要なシークレットは平時にContainer Appsへ配布する案を検証する。Cosmos DBやWeb PubSubを採用する場合も、新規接続を含めて確認する。[PostgreSQL認証](https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/quickstart-create-server)、[Azure SQLの認証](https://learn.microsoft.com/en-us/azure/azure-sql/database/authentication-azure-ad-only-authentication)、[アプリシークレット](https://learn.microsoft.com/en-us/azure/container-apps/manage-secrets)、[Cosmos DBのローカル認証](https://learn.microsoft.com/en-us/azure/cosmos-db/how-to-rotate-keys)、[Web PubSubのクライアント接続](https://learn.microsoft.com/en-us/azure/azure-web-pubsub/howto-generate-client-access-url)

Entra停止中のレプリカ再起動・増設を保証する場合は、ACRのイメージ再取得とシークレットの解決まで試験する。必要に応じ、ポリシーの範囲内でリポジトリ限定の読み取り権限などを検討する。[Container Appsのイメージ取得](https://learn.microsoft.com/en-us/azure/container-apps/managed-identity-image-pull)、[ACRのリポジトリ限定トークン](https://learn.microsoft.com/en-us/azure/container-registry/container-registry-token-based-repository-permissions)

## 受け入れ試験

以下の受け入れ試験は、アプリを配備した環境の検証用アカウントで行う。個人Azureでの本人1名の確認範囲は「今回の検証環境と合格条件」に限定する。

| 試験 | 合格条件 |
| --- | --- |
| **登録と復旧** | iPhone・Androidの実機で、QR登録、PC承認、再ログイン、テスト通知を順に確認する。未承認・期限切れ・使用済みQRでは使えない。生体認証とOSが提供するPIN等、キャンセル後の再試行、予備キー・旧キーの失効を確認する。 |
| **社員登録Web・Entra設定** | 検証テナントの対象社員が会社PCから既存の認証方法でOIDCを完了し、SCIMで事前同期した同一社員としてQRを発行できる。登録後はpi-poのパスキーで再ログインできる。対象外社員と、管理権限を持たない社員からの管理API呼び出しを拒否する。 |
| **Webの独立リリース** | 社員登録Webと管理Webのイメージを個別にビルドし、一方だけ更新・切り戻しできる。更新対象のWebでは新アセットが参照され、もう一方のWebとAPIは同じ配信先で使える。 |
| **個人端末の情報保護** | 会社による端末登録をしていないiOS・Androidと署名済みビルドで、スクリーンショット・録画・画面共有・アプリ切り替え、コピー／共有、再起動後の保存跡、ロック画面のPushを確認する。個人スマホ用のAPIとPushから機密本文が配信されないこと、Entraを遮断しても登録済み端末でログイン・閲覧できることを確認する。 |
| **IT部門の発信試験** | Entra認証・SCIM・VPN・社内メールを遮断し、DB接続を張り直す。ログアウト済みの担当者が障害情報を公開し、社員が携帯回線でログインして影響範囲や回避策を確認できる。担当者が続報を出すと同じページに追加され、復旧後は対応中の表示から外れる。再通知は最新版が未読の社員に届く。平時のお知らせと新機能も同じアプリから確認できる。 |
| **個人LINEを使わない連絡** | 同じ遮断条件で、社外のiPhone・Androidから社員がログインし、自分でグループ作成・メンバー追加・送受信ができる。通知を許可した別の社員がアプリを閉じた状態で新着を受け、そこから会話を開ける。通信断から復帰しても保存済みの履歴に欠落・二重投稿がない。 |
| **退職・停止・グループ除外** | Entraでの停止やpi-poでの手動停止が、新規ログイン・既存セッション・既存のリアルタイム接続・未送信の通知に反映される。グループ除外は該当グループの履歴・送信・配信に反映される。同期再開で手動停止が解除されない。 |
| **配信障害と負荷** | Push拒否時も直接起動して使え、配信失敗の状態が分かる。リアルタイム配信停止時は履歴APIで追いつける。共通の業務DBが稼働している状態で、チャット専用サービスを止めた場合やチャットが集中した場合も、IT部門の発信・閲覧が合意した時間内に処理される。配布用署名のアプリでも確認する。 |

## 初版の確定前に決めること

- **利用者と運用。** 対応OS・配布方法、社員検索の表示項目、グループ履歴の公開範囲、保存・削除・監査のルール。登録できない社員や通知が届かない社員への連絡方法。
- **障害時の基準。** 想定社員数・同時接続数、初報・続報の目標時間、台帳が古い場合の扱い、再登録・再起動・増設の保証範囲、復元の目標。
- **配備構成。** 公開ドメインと署名、Expo SDKとパスキーライブラリの実機互換性、Entraの属性マッピング、チャットの保存先を分ける条件、社内ポリシーで許されるサービス間認証、Azureリージョンと冗長性。

## 将来の拡張

初版のIT部門からの発信とグループチャットに続き、社員のマイページ、会社への連絡・申請を検討する。人事システムが正本の情報とpi-poが新たに持つ情報を区別し、用途ごとに閲覧できる人・保存期間・障害時に継続する操作を決める。チャットの添付・通話、Entraのグループ同期も利用状況に応じて優先順位を決める。

機密データは、どの項目を誰から守るかを先に決める。例えば申請の特定項目をDB管理者にも見せない要件なら、**Azure SQLのAlways Encrypted** が主DB選定の理由になり得る。FastAPIのコンテナからMicrosoft ODBC Driverで暗号列の読み書きと鍵の取得を検証する。PostgreSQLではアプリ側の暗号化を比較できる。[Azure SQLのAlways Encrypted](https://learn.microsoft.com/en-us/sql/relational-databases/security/encryption/always-encrypted-database-engine?view=sql-server-ver17)、[ODBCのAlways Encrypted対応](https://learn.microsoft.com/en-us/sql/connect/odbc/using-always-encrypted-with-the-odbc-driver?view=sql-server-ver17)、[PostgreSQLの暗号化に関する注意](https://www.postgresql.org/docs/current/pgcrypto.html#PGCRYPTO-SECURITY-LIMITATIONS)

Cosmos DB for NoSQLにもフィールド単位のAlways Encryptedがある。チャット本文に適用する場合は検索・削除・監査への影響を確認する。いずれもKey Vaultで鍵を管理するなら、Entra停止時に鍵を新しく取得できないことを想定し、IT部門の発信と閲覧を継続できる構成にする。[Cosmos DBのAlways Encrypted](https://learn.microsoft.com/en-us/azure/cosmos-db/how-to-always-encrypted)、[Key Vaultの認証](https://learn.microsoft.com/en-us/azure/key-vault/general/authentication)
