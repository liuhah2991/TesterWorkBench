/** simple-mind-map 未随包提供可用的类型声明，这里给最小心手写声明。 */
declare module 'simple-mind-map' {
  const MindMap: {
    new (opt: Record<string, unknown>): any;
    usePlugin(plugin: unknown): typeof MindMap;
  };
  export default MindMap;
}

declare module 'simple-mind-map/src/plugins/*' {
  const plugin: unknown;
  export default plugin;
}

declare module 'simple-mind-map/dist/*.css';
