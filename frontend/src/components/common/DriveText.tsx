// 不嵌入外部影像，也不自動向雲端硬碟發請求。分享權限由檔案持有人設定。
const driveLink = /^https:\/\/drive\.google\.com\/(?:file\/d\/[\w-]+(?:\/(?:view|preview))?|drive\/(?:u\/\d+\/)?folders\/[\w-]+)\/?(?:\?[\w%&=.+-]+)?$/

export function DriveText({ text }: { text: string }) {
  return <span className="whitespace-pre-wrap wrap-anywhere">
    {text.split(/(https:\/\/[^\s，。；、！？「」『』（）<>]+)/gu).map((part, index) =>
      driveLink.test(part)
        ? <a key={index} href={part} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4 hover:decoration-2 focus-visible:ring-2 focus-visible:ring-ring">
            開啟雲端硬碟{part.includes('/folders/') ? '資料夾' : '檔案'}（新分頁）
          </a>
        : part)}
  </span>
}
