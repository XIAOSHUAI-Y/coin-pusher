/** 后台切换以 hidden 为主要保存时点，pagehide 补充覆盖导航；恢复保持暂停等待用户继续。 */
export function bindPageLifecycle({page=window,document=globalThis.document,backgroundTest=false,suspend,resume,contextLost,contextRestored,contextFailed}){
  document.addEventListener('visibilitychange',()=>{if(document.hidden){if(!backgroundTest)suspend();}else resume();});
  page.addEventListener('pagehide',()=>{if(!backgroundTest)suspend();});
  page.addEventListener('pageshow',resume);
  page.addEventListener('blur',()=>{if(!backgroundTest)suspend();});
  page.addEventListener('game-context-lost',()=>{suspend();contextLost();});
  page.addEventListener('game-context-restored',contextRestored);
  page.addEventListener('game-context-failed',contextFailed);
}
