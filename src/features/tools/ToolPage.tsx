import { Suspense, lazy } from 'react';
import { Wrench } from 'lucide-react';
import { useRouter } from '../../router';
import { ToolLayout } from '../../components/ToolLayout';
import { Button, EmptyState, Spinner } from '../../components/ui';
import { getTool } from './registry';
import ToolRunner from './ToolRunner';

// 特殊工具（正则 / 对比 / 图片 / HTTP / 二维码）按需加载，避免进入工具箱首页就下载编辑器与二维码依赖
const SpecialTools = lazy(() => import('./SpecialTools'));

export default function ToolPage({ slug }: { slug: string }) {
  const { navigate } = useRouter();
  const tool = getTool(slug);
  if (!tool) {
    return (
      <EmptyState icon={<Wrench size={24} />} title="工具不存在"
        description={`未找到 slug 为 ${slug} 的可用工具`}
        action={<Button variant="primary" onClick={() => navigate('/tools')}>返回工具箱</Button>} />
    );
  }
  return (
    <ToolLayout tool={tool}>
      <div className="tool-workspace">
        {tool.kind === 'special'
          ? <Suspense fallback={<Spinner label="正在加载工具组件..." />}><SpecialTools tool={tool} /></Suspense>
          : <ToolRunner key={tool.slug} tool={tool} />}
      </div>
    </ToolLayout>
  );
}
