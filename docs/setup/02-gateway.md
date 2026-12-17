# 2. 公開ゲートウェイに Azure DNS のホスト名を割り当てる

## ゲートウェイの既定 FQDN を取得する

[第0章](00-public-dns.md)で用意した Azure DNS のゾーンと、そこに割り当てる公開ホスト名を使います。この章ではゾーンを `pipo.example.com`、公開ホスト名を `dev.pipo.example.com` とします。

第1章で用意した `params.local.json` の `phase` を `gateway` にして、`gatewayImageDigest` に ACR のイメージダイジェスト、`publicHostname` に公開ホスト名を記入します。リポジトリ名が既定の `pocket-gateway` と異なる場合は `gatewayImageRepository` も指定します。`customDomainCertificateId` は初回の証明書取得前だけ空または省略とします。配備済みゲートウェイの更新には保存済みの証明書 ID を使います。[ゲートウェイのテンプレート](../../infra/modules/container-apps/frontend.bicep)

```powershell
azd up
azd env get-value PIPO_GATEWAY_HOST
```

`PIPO_GATEWAY_HOST` は Azure Container Apps（ACA）が発行したゲートウェイの既定 FQDN です。次の CNAME の値に使います。

## Azure DNS に CNAME と TXT を登録する

Azure ポータルでゲートウェイの Container App を開き、「カスタム ドメイン」→「カスタム ドメインの追加」を選びます。TLS/SSL 証明書で「マネージド証明書」、ドメインに公開ホスト名、レコードの種類に「CNAME」を指定します。「ドメインの検証」に表示される確認コードを控え、Azure DNS のパブリックゾーンに次のレコードセットを作成します。

| 種類 | ゾーン内の名前 | 値 |
| --- | --- | --- |
| CNAME | `dev` | `PIPO_GATEWAY_HOST` の既定 FQDN。スキームやパスを付けずに直接指定します。 |
| TXT | `asuid.dev` | ゲートウェイのドメイン確認コード |

名前はゾーンからの相対名です。たとえば既存の `example.com` ゾーンで同じ公開ホスト名を管理する場合は `dev.pipo` と `asuid.dev.pipo` になります。`nslookup -type=CNAME dev.pipo.example.com` と `nslookup -type=TXT asuid.dev.pipo.example.com` で公開 DNS の応答を確認します。

## 証明書をバインドし、次の配備に引き継ぐ

1. ゲートウェイの「カスタム ドメインの追加」に戻り、「検証」→「追加」を選びます。発行とバインドが完了し、対象ホスト名が `Secured` と表示されるまで待ちます。発行・自動更新には、CNAME が ACA の既定 FQDN を直接指し、公開 ingress に DigiCert が到達できる状態を維持します。CAA で発行元を制限している場合は DigiCert（`0 issue "digicert.com"`）を許可します。[ACA のカスタムドメインとマネージド証明書](https://learn.microsoft.com/azure/container-apps/custom-domains-managed-certificates)
2. ゲートウェイの概要から「JSON ビュー」を開き、`properties.configuration.ingress.customDomains` のうち `name` が公開ホスト名と一致する要素を探します。`bindingType` が `SniEnabled` であることを確認し、`certificateId` の完全なリソース ID を `params.local.json` の `customDomainCertificateId` に保存します。以降の `azd up` でもこの値と `publicHostname` を引き継ぎます。証明書 ID が空のまま再適用すると Bicep がゲートウェイのバインドを外します。
3. `https://dev.pipo.example.com/_pocket/gateway-health` を配備先の公開ホスト名で開き、TLS 検証が通り、HTTP 200 と本文 `ok` が返ることを確認します。第3章以降の `<host>` にはこの公開ホスト名を使います。Web・API・DB を通る経路は第4章で確認します。

ACA の標準 ingress がゲートウェイに HTTPS を転送します。標準 ingress は環境単位の管理プロキシを2台から自動調整します。dev はゲートウェイにも最小1レプリカを割り当てます。[ACA 環境の ingress](https://learn.microsoft.com/azure/container-apps/ingress-environment-configuration)

[前の章](01-prerequisites.md) · [目次](README.md) · [次の章](03-entra.md)
