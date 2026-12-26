/**
 * CyberChef 官方静态版的嵌入页。
 * 工具本体位于 public/cyberchef/，本组件只负责用 iframe 占满工作台主区域，
 * 不修改 CyberChef 的任何源码。
 */
export default function CyberChefPage() {
  return (
    <div className="-mx-3 md:-mx-5 -my-4 h-[calc(100vh-56px)] min-h-[560px] bg-white">
      <iframe
        src="/cyberchef/index.html"
        title="CyberChef"
        className="w-full h-full border-0"
        allow="clipboard-read; clipboard-write"
      />
    </div>
  );
}
