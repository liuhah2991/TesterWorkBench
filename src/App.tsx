import { Component, Suspense, lazy, type ErrorInfo, type ReactNode } from 'react';
import { RouterProvider, useRouter } from './router';
import { AppShell } from './components/AppShell';
import { Alert, Button, Spinner } from './components/ui';

// 路由级懒加载：编辑器、二维码、Markdown 渲染等重依赖按需下载
const Dashboard = lazy(() => import('./features/dashboard/Dashboard'));
const ToolsHome = lazy(() => import('./features/tools/ToolsHome'));
const ToolPage = lazy(() => import('./features/tools/ToolPage'));
const ApiClient = lazy(() => import('./features/api-client/ApiClient'));
const CyberChefPage = lazy(() => import('./features/cyberchef/CyberChefPage'));
const MindMap = lazy(() => import('./features/mindmap/MindMap'));
const Knowledge = lazy(() => import('./features/knowledge/Knowledge'));
const Tasks = lazy(() => import('./features/tasks/Tasks'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'));

class ErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(err: Error) { return { error: err.message }; }
  componentDidCatch(err: Error, info: ErrorInfo) { console.error('[workbench]', err, info); }
  render() {
    if (this.state.error) {
      return (
        <div className="max-w-xl mx-auto mt-16">
          <Alert tone="red">页面加载失败：{this.state.error}</Alert>
          <Button onClick={() => { this.setState({ error: '' }); window.location.reload(); }}>重新加载</Button>
        </div>
      );
    }
    return this.props.children;
  }
}

function RoutedView() {
  const { route, navigate } = useRouter();
  const [head, second] = route.segments;
  switch (head) {
    case undefined:
      return <Dashboard />;
    case 'api-client':
      return <ApiClient />;
    case 'tools':
      if (second === 'http-tester') return <ApiClient />;
      return second ? <ToolPage slug={second} /> : <ToolsHome />;
    case 'cyberchef':
      return <CyberChefPage />;
    case 'mindmap':
      return <MindMap docId={second ? Number(second) : null} />;
    case 'knowledge':
      return <Knowledge docId={second ? Number(second) : null} />;
    case 'tasks':
      return <Tasks />;
    case 'settings':
      return <SettingsPage />;
    default:
      return (
        <div className="text-center py-20">
          <p className="text-sm text-[var(--text-secondary)]">页面不存在：{route.path}</p>
          <Button className="mt-4" onClick={() => navigate('/')}>返回首页</Button>
        </div>
      );
  }
}

export default function App() {
  return (
    <RouterProvider>
      <AppShell>
        <ErrorBoundary>
          <Suspense fallback={<Spinner label="正在加载模块..." />}>
            <RoutedView />
          </Suspense>
        </ErrorBoundary>
      </AppShell>
    </RouterProvider>
  );
}
