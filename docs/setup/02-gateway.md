# 2. 公開ゲートウェイを起動する

1. `frontend.bicep` の `gatewayImageDigest` に、前章で ACR に格納したゲートウェイのイメージダイジェストを指定します。`registrationImageDigest`、`webImageDigest` は空にして、ゲートウェイを先に配備します。ACA の既定の HTTPS ホストを使うので、`customDomainCertificateId` は空にします。[フロントエンドの Bicep モジュール](../../infra/bicep/modules/frontend.bicep)
2. 出力 `gatewayHost` のFQDNを記録します。以降の章の `<host>` にこの値を使います。
3. `https://<host>/_pocket/gateway-health` を開き、HTTP 200 と本文 `ok` を確認します。この時点ではゲートウェイの HTTPS 入口を確認できます。API と DB の疎通は第4章で確認します。

[前の章](01-prerequisites.md) · [目次](README.md) · [次の章](03-entra.md)
