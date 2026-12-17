# 0. Azure に公開 DNS ゾーンを用意する

最初に dev の公開ホスト名を決め、その名前を管理する **Azure パブリック DNS ゾーン**を用意します。たとえば `dev.pipo.example.com` を公開ホスト名にすると、Entra の戻り先は `https://dev.pipo.example.com/api/entra/callback` です。ホスト名が決まった時点でアプリ登録に必要な情報を準備できます。[Entra の設定](03-entra.md)

## ゾーンを選ぶ

| 現在の管理状況 | 今行う作業 |
| --- | --- |
| `example.com` または `pipo.example.com` がすでに Azure DNS に委任されている | Azure ポータルの「DNS ゾーン」で該当ゾーンを開き、そのまま使います。下の手順で委任先を確認します。 |
| `example.com` は別の DNS で管理している、または pi-po 用のゾーンを独立して管理したい | Azure に `pipo.example.com` を作り、親の `example.com` で `pipo` だけを Azure に委任します。 |

利用する親ドメインの管理先と、DNS 用のサブスクリプション・リソースグループを確認します。既存ゾーンを使う場合は CNAME・TXT を編集できる権限、新設する場合はゾーンを作成する権限と、親側で NS 委任を設定できる担当者を確認します。アプリの配備先は第1章で別途選べます。

## 子ゾーンを新設する場合

1. Azure ポータルで「DNS ゾーン」→「作成」を開きます。DNS 用サブスクリプションとリソースグループを選び、ゾーンの完全名（例 `pipo.example.com`）を指定して作成します。親も Azure DNS にある場合は、親ゾーンの「子ゾーン」から名前 `pipo` を指定して作成できます。
2. 作成したゾーンの「概要」で、割り当てられたネームサーバー（NS）をすべて控えます。
3. 親ゾーン `example.com` の管理画面で、名前 `pipo` の **NS** レコードセットにその全件を登録します。Azure の「子ゾーン」から作成した場合は、自動で追加された親側の NS が割当値と一致していることを確認します。既存の委任先がある場合は、そのゾーンで使用中のレコードを確認し、管理者と切り替えを調整します。

[Azure DNS ゾーンの作成](https://learn.microsoft.com/azure/dns/dns-getstarted-portal) · [子ゾーンの委任](https://learn.microsoft.com/azure/dns/tutorial-public-dns-zones-child)

## 委任を確認する

外部の再帰 DNS から、選んだゾーンの NS を照会します。次の PowerShell 例では、新設した子ゾーンを指定しています。既存の `example.com` を直接使う場合はそのゾーン名に置き換えます。

```powershell
$zoneName = 'pipo.example.com'
$resolver = '<利用する外部再帰 DNS サーバーの IP アドレス>'
Resolve-DnsName -Name $zoneName -Type NS -Server $resolver -DnsOnly |
  Where-Object Type -eq NS |
  Select-Object -ExpandProperty NameHost
```

回答の NS が、順序によらず Azure ポータルに表示される割当 NS と全件一致すれば準備完了です。実際のゾーン名、公開ホスト名、DNS 用サブスクリプション、リソースグループ、NS の照合結果は Git 管理外の `.local/dev/` に控えます。

公開ホストの CNAME と所有権確認用 TXT は、ゲートウェイの既定 FQDN と検証 ID が分かる[第2章](02-gateway.md)で登録します。

[目次](README.md) · [第1章 配備先とイメージを用意する](01-prerequisites.md)
