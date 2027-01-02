import type { versionHistoryEn } from "./versionHistoryEn.ts";

export const versionHistoryPtBr: typeof versionHistoryEn = {
  current: "Atual",
  empty: "Ainda não há versões para mostrar.",
  failed: "Não foi possível carregar o histórico de versões.",
  tryAgain: "Tentar novamente",
  updatesHead: "Atualizações",
  showWhatsNew: "Mostrar novidades",
  showWhatsNewNote:
    "Depois de uma atualização, um cartão mostra o que mudou. Com isso desligado, as notas de cada versão continuam aqui.",
  betaTester: "Beta tester",
  betaTesterNote:
    "Receba as versões novas antes de todo mundo. Elas podem ter problemas. Ao desligar, este celular fica na versão atual até a estável alcançar.",
  switchToStableTitle: "Voltar para uma versão estável",
  switchToStableMessage:
    "As atualizações estáveis são liberadas para todo mundo depois dos testes beta. Se a versão estável for mais antiga que a instalada, este celular mantém a versão atual até haver uma atualização estável compatível. Nenhuma música ou outro dado será apagado.",
  switchToStableAction: "Voltar para estável",
  logsHead: "Logs",
  sendLogs: "Enviar logs para o Leo",
  sendLogsNote:
    "Com isso ligado, os registros de erros vão para o Leo pela internet, sem você precisar mandar o arquivo para ele.",
  exportLogs: "Exportar logs",
  couldntExportLogs: "Não foi possível exportar os logs",
  diagnosticsHead: "Diagnósticos",
  crash: "Provocar falha no Wave (Kotlin)",
  freezeJs: "Travar a thread JS por 5 s",
  debugNote:
    "Apenas em versões de depuração. A próxima exportação mostra a falha, identificada na próxima inicialização, ou o travamento.",
};
