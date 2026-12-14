# カメラ入力の比較テスト

Issue: <https://github.com/koki-h/cellcounter-web/issues/3>

ブランチ: `experiment/camera-webgl`

テストURL: <https://cellcounter-camera-test.earlysloth32769.chatgpt.site/>

## 目的と比較条件

iOS版に比べてWeb版のカメラ映像で対象が暗く見え、Autoの閾値が低くなるという観察を調べます。この変更は原因の確定や改善の保証ではありません。

| 方式 | 解析入力を得る経路 |
| --- | --- |
| WebGL（初期選択） | `HTMLVideoElement` → WebGLテクスチャ → RGBAの`readPixels` → 既存Worker |
| 従来方式 | 同じ`HTMLVideoElement` → Canvas 2Dの`drawImage` → `getImageData` → 既存Worker |
| カメラで写真を撮る | `input type=file accept=image/* capture=environment` → 写真デコード → 既存の写真解析 |

ライブ方式の切り替えでは同じカメラストリームを維持します。カメラ要求（1920×1080を優先、30fps）、解析の長辺1920px上限、グレースケール変換、CLAHE、Auto（大津の二値化）、面積による絞り込みは共通です。コントラストやガンマの補正は追加していません。

WebGLもブラウザーのカメラ取得機能を使います。カメラの露出やレンズ選択より後の読み取り経路を比較する実験です。縮小が生じる場合は、Canvas 2DとWebGLの補間方法の差も含まれます。元のカメラ映像が長辺1920px以下なら、この要因を避けられます。

静止画撮影はライブ入力とは別の比較です。端末・ブラウザーによりファイル選択画面が出る場合があり、Appleの標準カメラアプリと全く同じ画像処理を保証するものではありません。

## 試し方

1. iPhoneのSafariでテストURLを開き、カメラを許可します。
2. 以前の比較と同じ被写体・照明・Areaの設定でAutoをオンにします。
3. **WebGL → 従来方式 → WebGL** と数秒ずつ切り替えます。選択したカメラ、画角、端末の位置は固定します。
4. 各方式のIntensity、検出数、対象の明るさ、動作速度を比較します。
5. 各方式で「一時停止」し、概要画面の「解析の診断（任意）」から解析前PNGを保存できます。再開してから次の方式に切り替えます。
6. ライブ入力で差がなければ「カメラで写真を撮る」で静止画入力も比較します。

PNGは入力方式と閾値を含むファイル名になります。保存する画素は、ブラウザーで取り込み・必要な縮小を行った後、グレースケールやCLAHE・輪郭描画を行う前のものです。センサーRAWではありません。画像は解析のためにサーバーへ送信しません。

WebGLが使えない場合は、理由を画面に表示して従来方式へ切り替えます。選択表示も実際の方式へ更新されます。一時停止中は取得済みの入力を保持するため、方式の変更は無効になります。

## 検証

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run dev
```

`app/capture-self-test.html` はブラウザー内で既知の色・暗い階調・非対称な画像と合成映像を使い、上下左右、RGBの順序、縮小、サイズ変更、転送済みバッファーからの復帰、終了処理を検証します。物理カメラのコントラスト改善を検証するものではありません。

## テスト環境

通常版GitHub Pagesとは別オリジンのSitesに、開発ブランチのスナップショットを配備します。設定、カメラ許可、Service Worker、キャッシュは通常版と独立しています。Sitesは作成時の所有者限定アクセスを保っています。ホーム画面名は `CC Test`、画面にはTEST表示とビルドIDを表示します。

GitHubのブランチ更新とSitesの配備は別の操作です。このブランチを更新しただけではテストURLは更新されません。配備時には同じソースでビルドした`dist/`をSitesのルートに配置します。Sites側の`.openai/hosting.json`でサイトIDと静的ディレクトリ`dist`を指定します。

このブランチではPagesのアップロードと配備を`refs/heads/main`に限定しています。Pull RequestのCIはテストとビルドを行います。テスト結果と実機での観察が揃うまで、通常版へのマージは行いません。

## 一次資料

- [WebGL 1.0仕様](https://registry.khronos.org/webgl/specs/latest/1.0/) — 映像テクスチャ、色変換、画素読み取り。リンク先の最新版はEditor’s Draftです。
- [HTML Media Capture](https://www.w3.org/TR/html-media-capture/) — `capture=environment`による撮影入力。
