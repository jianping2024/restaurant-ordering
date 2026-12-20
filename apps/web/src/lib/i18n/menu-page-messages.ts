import type { Language } from '@/types';

export const MENU_PAGE_MESSAGES: Record<Language, {
  table: string;
  /** Pill next to table name when session channel is takeaway. */
  takeawayBadge: string;
  noItems: string;
  orderedTitle: string;
  orderedDrawerTitle: string;
  orderedSubmittedHint: string;
  noOrders: string;
  orderedCount: string;
  viewOrdered: string;
  continueOrdering: string;
  placeOrder: string;
  viewBillLink: string;
  billDisabledHint: string;
  individualCalledHint: string;
  submitCooldownWait: string;
  orderSuccess: string;
  demoMode: string;
  freeSignup: string;
  demoToastTitle: string;
  demoToastDesc: string;
  submitFailed: string;
  submitRateLimited: string;
  /** Title for open-table order-stop notice sheet. */
  orderStopTitle: string;
  /** Body template: {hours} = today's windows, {stop} = HH:mm. */
  orderStopBody: string;
  orderStopDismiss: string;
  buffetChangedRetry: string;
  demoStep: string;
  demoOpenKitchen: string;
  demoOpenWaiter: string;
  demoBackHub: string;
  viewCart: string;
  footerTotal: string;
  locationNotSupported: string;
  locationPermissionDenied: string;
  locationCheckFailed: string;
  locationTooFar: string;
  locationPromptModalTitle: string;
  locationPromptRetryAction: string;
  locationPromptRelocateAction: string;
  locationPromptCancel: string;
  locationPromptTooFarDetail: string;
  locationPromptTooFarNoDetail: string;
  locationPromptDeniedIntro: string;
  locationPromptCheckFailedHint: string;
  locationPromptAutoReturnHint: string;
  locationPromptGuideIosSafari: string;
  locationPromptGuideIosOther: string;
  locationPromptGuideAndroidChrome: string;
  locationPromptGuideWechat: string;
  locationPromptGuideOther: string;
  printEnqueueNoStation: string;
  printEnqueueFailed: string;
  printEnqueueRateLimited: string;
  waitingForBuffet: string;
  /** Sole on-screen table headcount line (guest sticky + staff continue-order). Use {guests}. */
  tableGuestsCap: string;
  buffetRequired: string;
  sushiLimitHint: string;
  perPersonLimitReached: string;
  limitedItemNeedsHeadcount: string;
  /** Dish not served in this table's menu time slot (append / round write refused). */
  menuItemOffTimeSlot: string;
  staffOverageConfirmTitle: string;
  staffOverageFirstCrossMessage: string;
  staffOverageMoreToast: string;
  staffOverageSubmitTitle: string;
  staffOverageSubmitIntro: string;
  staffOverageSubmitLine: string;
  staffOverageConfirm: string;
  staffOverageCancel: string;
  subcategoryAll: string;
  recommended: string;
  /** Guest menu: search by item code or dish name (locate, not filter-replace). */
  dishSearchPlaceholder: string;
  dishSearchClear: string;
  dishSearchAria: string;
  dishSearchNoResults: string;
  catalogLoading: string;
  /** Cart drawer title. */
  cartTitle: string;
  /** Cart drawer total label (no currency). */
  cartTotalLabel: string;
  /** Cart header: clear all lines. */
  cartClear: string;
  cartClearConfirmTitle: string;
  cartClearConfirmMessage: string;
  cartClearConfirm: string;
  cartClearCancel: string;
  /** Cart line trash aria-label. */
  cartRemoveLineAria: string;
  cartNotePlaceholder: string;
  /** Menu card + button aria-label. */
  itemAdd: string;
  itemSoldOut: string;
  /** Collapsed list qty button (opens −/+); `{qty}` = cart portions. */
  itemQtyEditAria: string;
  itemDecreaseAria: string;
  itemIncreaseAria: string;
  noQuickNotes: string;
  /** Item detail close (CustomerMenuItemDetailSheet — phone fullscreen / lg dialog). */
  itemDetailClose: string;
  itemDetailPrevDish: string;
  itemDetailNextDish: string;
  itemOpenDetailAria: string;
  itemFree: string;
  itemBadgeRound: string;
  itemBadgePaid: string;
  itemAllergensTitle: string;
  itemAllergensUnmarked: string;
  itemVegetarianBadge: string;
  itemDetailNotesTitle: string;
  dietaryFilterVegetarian: string;
  dietaryFilterAllergen: string;
  dietaryFilterAllergenCount: string;
  dietaryFilterAllergenTitle: string;
  dietaryFilterAllergenHint: string;
  dietaryFilterAllergenClear: string;
  dietaryFilterAllergenDone: string;
  itemDetailDescriptionTitle: string;
  itemDetailDescriptionEmpty: string;
  itemDetailAddToRound: string;
  itemDetailAddToCart: string;
  itemDetailDone: string;
  /** Dish detail: choice groups section title. */
  itemDetailChoicesTitle: string;
  /** Dish detail: add-ons (topping_binding) section title. */
  itemDetailRelatedDishesTitle: string;
  itemDetailRelatedDishesOptional: string;
  itemDetailRelatedDishesRequired: string;
}> = {
  pt: {
    table: 'Mesa',
    takeawayBadge: 'Takeaway',
    noItems: 'Sem pratos nesta categoria',
    orderedTitle: 'Pedidos feitos',
    orderedDrawerTitle: 'Pedidos feitos ({count})',
    orderedSubmittedHint: 'Pratos ja enviados: peca ao staff para alterar.',
    noOrders: 'Nenhum pedido enviado ainda',
    orderedCount: '{count} prato(s)',
    viewOrdered: 'Ver pedidos',
    continueOrdering: 'Pedir mais',
    placeOrder: 'Enviar pedido',
    viewBillLink: 'Ver conta',
    billDisabledHint: 'Esta mesa esta em processo de fechamento. Nao e possivel adicionar novos pratos agora.',
    individualCalledHint: 'Pediu a conta: nao pode adicionar pratos. Se precisar de mais pratos, fale com um empregado.',
    submitCooldownWait: 'Aguarde {seconds} s',
    orderSuccess: 'Pedido enviado!',
    demoMode: 'Modo demo · os dados sao apenas ilustrativos, o pedido nao sera enviado',
    freeSignup: 'Login do dono',
    demoToastTitle: 'Modo demonstracao',
    demoToastDesc: 'No ambiente real, a cozinha recebera seu pedido imediatamente.',
    submitFailed: 'Falha ao enviar pedido, tente novamente.',
    submitRateLimited: 'Demasiados pedidos; tente novamente dentro de um minuto.',
    orderStopTitle: 'Pedidos encerrados',
    orderStopBody:
      'O horario de funcionamento e {hours}. Apos as {stop} nao aceitamos mais pedidos. Pedimos desculpa.',
    orderStopDismiss: 'Entendi',
    buffetChangedRetry: 'A mesa mudou de buffet; os preços foram atualizados. Envie novamente.',
    demoStep: 'Passo 1/3: faça o pedido na visão do cliente.',
    demoOpenKitchen: 'Abrir visão da cozinha',
    demoOpenWaiter: 'Abrir painel do garcom',
    demoBackHub: 'Voltar ao hub demo',
    viewCart: 'Ver carrinho',
    footerTotal: 'Total:',
    locationNotSupported: 'Este dispositivo nao suporta localizacao. Nao e possivel pedir aqui.',
    locationPermissionDenied: 'Permita o acesso a localizacao para pedir neste restaurante.',
    locationCheckFailed: 'Nao foi possivel obter a sua localizacao. Tente novamente.',
    locationTooFar: 'Volte ao restaurante para pedir.',
    locationPromptModalTitle: 'Confirmar que esta no restaurante',
    locationPromptRetryAction: 'Permitir localizacao e continuar',
    locationPromptRelocateAction: 'Verificar localizacao novamente',
    locationPromptCancel: 'Fechar',
    locationPromptTooFarDetail:
      'Distancia atual estimada: {distance} m (limite do restaurante: {radius} m). Se ja esta no restaurante, toque abaixo para verificar de novo.',
    locationPromptTooFarNoDetail:
      'Se ja esta no restaurante, toque abaixo para atualizar a sua localizacao.',
    locationPromptDeniedIntro:
      'Como o navegador guarda a recusa, atualizar a pagina nao volta a mostrar o aviso. Ative seguindo os passos abaixo — ao regressar, o pedido continua automaticamente:',
    locationPromptCheckFailedHint:
      'Confirme que os Servicos de Localizacao / GPS do telemovel estao ativos ou ligue-se ao Wi-Fi do restaurante e tente novamente.',
    locationPromptAutoReturnHint:
      'Depois de ativar nas definicoes, volte a esta pagina para validar e enviar o pedido automaticamente.',
    locationPromptGuideIosSafari:
      '1. Toque no icone a esquerda da barra de endereco (aA / icone de pagina)\n2. Entre em "Definicoes do website"\n3. Mude "Localizacao" para "Permitir" (se continuar bloqueado, ative em Definicoes do iPhone → Privacidade → Servicos de Localizacao → Sites do Safari)',
    locationPromptGuideIosOther:
      '1. Abra as Definicoes do iPhone → Privacidade e Seguranca → Servicos de Localizacao\n2. Permita a localizacao para este navegador\n3. Volte a esta pagina para continuar automaticamente',
    locationPromptGuideAndroidChrome:
      '1. Toque no icone a esquerda da barra de endereco\n2. Entre em "Permissoes" → "Localizacao"\n3. Ative a permissao e confirme que o GPS do telemovel esta ligado',
    locationPromptGuideWechat:
      '1. Toque em "..." no canto superior direito e escolha "Abrir no navegador"\n2. Ou ative a localizacao para a aplicacao nas definicoes do telemovel e volte aqui',
    locationPromptGuideOther:
      '1. Permita o acesso a localizacao nas definicoes do navegador (icone da barra de endereco) e do telemovel\n2. Volte a esta pagina ou toque abaixo para tentar de novo',
    printEnqueueNoStation:
      'Pedido guardado, mas nenhum talao de estacao: ligue uma estacao de impressao na categoria ou no prato (Menu nas definicoes).',
    printEnqueueFailed: 'Pedido guardado, mas o envio para impressao falhou. Verifique o assistente de impressao.',
    printEnqueueRateLimited: 'Demasiados pedidos de impressao; tente novamente dentro de um minuto.',
    waitingForBuffet: 'Aguarde: o garcom deve registar o buffet desta mesa antes de pedir pratos.',
    tableGuestsCap: '{guests} pessoas',
    buffetRequired: 'O garcom ainda nao activou esta mesa. Peça para registar o buffet primeiro.',
    sushiLimitHint: 'Inclui {perPerson}/pessoa; extra €{price}/un. Pecao staff para ultrapassar.',
    perPersonLimitReached: 'Atingiu o limite incluido. Peca ao staff para adicionar (preco extra).',
    limitedItemNeedsHeadcount: 'Registe primeiro o numero de pessoas na mesa para pedir este prato.',
    menuItemOffTimeSlot: 'Este prato não está disponível neste horário. Atualize o menu e tente de novo.',
    staffOverageConfirmTitle: 'Confirmar preco extra',
    staffOverageFirstCrossMessage:
      '"{name}" tera {qty} un. ao preco extra €{price}/un. no fecho da conta (subtotal €{subtotal}). Continuar?',
    staffOverageMoreToast:
      '"{name}": +{qty} un. serao cobradas ao preco extra €{price}/un. no fecho.',
    staffOverageSubmitTitle: 'Confirmar envio com extra',
    staffOverageSubmitIntro: 'No fecho da conta sera cobrado preco extra para:',
    staffOverageSubmitLine: '• {name}: {qty} × €{price} = €{subtotal}',
    staffOverageConfirm: 'Confirmar',
    staffOverageCancel: 'Cancelar',
    subcategoryAll: 'Tudo',
    recommended: 'Recomendados',
    dishSearchPlaceholder: 'Codigo ou nome do prato',
    dishSearchClear: 'Limpar pesquisa',
    dishSearchAria: 'Pesquisar prato por codigo ou nome',
    dishSearchNoResults: 'Nenhum prato encontrado',
    catalogLoading: 'A carregar menu…',
    cartTitle: 'Carrinho',
    cartTotalLabel: 'Total',
    cartClear: 'Limpar',
    cartClearConfirmTitle: 'Limpar o carrinho?',
    cartClearConfirmMessage: 'Todos os itens ainda nao enviados serao removidos. Esta acao nao pode ser desfeita.',
    cartClearConfirm: 'Limpar',
    cartClearCancel: 'Cancelar',
    cartRemoveLineAria: 'Remover este item',
    cartNotePlaceholder: 'Nota (ex.: sem sal, sem cebola)',
    itemAdd: '+ Adicionar',
    itemSoldOut: 'Esgotado',
    itemQtyEditAria: '{qty} no carrinho, alterar quantidade',
    itemDecreaseAria: 'Diminuir quantidade',
    itemIncreaseAria: 'Aumentar quantidade',
    noQuickNotes: 'Sem observacoes rapidas configuradas para este prato.',
    itemDetailClose: 'Fechar',
    itemDetailPrevDish: 'Prato anterior',
    itemDetailNextDish: 'Próximo prato',
    itemOpenDetailAria: 'Ver detalhes de {name}',
    itemFree: 'Grátis',
    itemBadgeRound: 'Ronda da mesa',
    itemBadgePaid: 'Pedido imediato',
    itemAllergensTitle: 'Alérgenos',
    itemAllergensUnmarked: 'Não marcado (não significa sem alérgenos)',
    itemVegetarianBadge: 'Vegetariano',
    itemDetailNotesTitle: 'Notas',
    dietaryFilterVegetarian: 'Veg.',
    dietaryFilterAllergen: 'Alérgenos',
    dietaryFilterAllergenCount: 'Alérgenos · {n}',
    dietaryFilterAllergenTitle: 'Evitar alérgenos',
    dietaryFilterAllergenHint:
      'Só esconde pratos que a loja marcou como contendo o alérgeno; não marcado continua visível (não marcado ≠ sem alérgeno).',
    dietaryFilterAllergenClear: 'Limpar',
    dietaryFilterAllergenDone: 'Concluir',
    itemDetailDescriptionTitle: 'Descrição',
    itemDetailDescriptionEmpty: 'Sem descrição para este prato.',
    itemDetailAddToRound: 'Adicionar à ronda',
    itemDetailAddToCart: 'Adicionar ao carrinho',
    itemDetailDone: 'Concluído',
    itemDetailChoicesTitle: 'Escolhas',
    itemDetailRelatedDishesTitle: 'Extras',
    itemDetailRelatedDishesOptional: 'Opcional',
    itemDetailRelatedDishesRequired: 'Obrigatório: escolha pelo menos um',
  },
  en: {
    table: 'Table',
    takeawayBadge: 'Takeaway',
    noItems: 'No items in this category',
    orderedTitle: 'Ordered',
    orderedDrawerTitle: 'Ordered ({count})',
    orderedSubmittedHint: 'Submitted items can only be changed by staff.',
    noOrders: 'No orders submitted yet',
    orderedCount: '{count} item(s)',
    viewOrdered: 'View ordered',
    continueOrdering: 'Order more',
    placeOrder: 'Place order',
    viewBillLink: 'View bill',
    billDisabledHint: 'This table is currently in checkout. Adding new dishes is temporarily unavailable.',
    individualCalledHint: 'You have called for your bill, so ordering is paused. Ask a waiter if you need to add dishes.',
    submitCooldownWait: 'Wait {seconds}s',
    orderSuccess: 'Order placed!',
    demoMode: 'Demo mode · data is for display only, orders are not submitted',
    freeSignup: 'Owner login',
    demoToastTitle: 'Demo mode',
    demoToastDesc: 'In a real setup, the kitchen receives your order instantly.',
    submitFailed: 'Failed to submit order, please try again.',
    submitRateLimited: 'Too many order requests; please try again in a moment.',
    orderStopTitle: 'Orders paused',
    orderStopBody:
      'Our business hours are {hours}. We stop taking orders after {stop}. Thank you for understanding.',
    orderStopDismiss: 'Got it',
    buffetChangedRetry: 'This table switched buffet; prices were updated. Please send again.',
    demoStep: 'Step 1/3: place order from customer view.',
    demoOpenKitchen: 'Open kitchen view',
    demoOpenWaiter: 'Open waiter dashboard',
    demoBackHub: 'Back to demo hub',
    viewCart: 'View cart',
    footerTotal: 'Total:',
    locationNotSupported: 'This device does not support location. Ordering is not available here.',
    locationPermissionDenied: 'Please allow location access to order at this restaurant.',
    locationCheckFailed: 'Unable to get your location right now. Please try again.',
    locationTooFar: 'Please order when you are at the restaurant.',
    locationPromptModalTitle: 'Confirm you are at the restaurant',
    locationPromptRetryAction: 'Allow location & continue',
    locationPromptRelocateAction: 'Check location again',
    locationPromptCancel: 'Close',
    locationPromptTooFarDetail:
      'Current distance is about {distance} m (allowed within {radius} m). If you are inside the restaurant, tap below to check again.',
    locationPromptTooFarNoDetail:
      'If you are inside the restaurant, tap below to refresh your location.',
    locationPromptDeniedIntro:
      'Browsers remember a denied decision, so refreshing will not prompt again. Enable location below — returning to this page continues automatically:',
    locationPromptCheckFailedHint:
      'Make sure Location Services / GPS is turned on for your phone, or connect to the restaurant Wi-Fi and try again.',
    locationPromptAutoReturnHint:
      'After turning location on in settings, switch back to this page to verify and submit automatically.',
    locationPromptGuideIosSafari:
      '1. Tap the icon on the left side of the address bar (aA / page settings)\n2. Tap "Website Settings"\n3. Set "Location" to "Allow" (also check iPhone Settings → Privacy & Security → Location Services → Safari Websites)',
    locationPromptGuideIosOther:
      '1. Open iPhone Settings → Privacy & Security → Location Services\n2. Enable location access for this browser\n3. Return to this page to continue automatically',
    locationPromptGuideAndroidChrome:
      '1. Tap the icon on the left side of the address bar\n2. Open "Permissions" → "Location"\n3. Turn location on and make sure your phone GPS toggle is enabled',
    locationPromptGuideWechat:
      '1. Tap "..." in the top-right corner and choose "Open in Browser"\n2. Or enable Location permission for this app in your phone settings and return here',
    locationPromptGuideOther:
      '1. Allow location access in your browser address bar settings and phone Location Services\n2. Switch back to this page or tap below to retry',
    printEnqueueNoStation:
      'Order saved, but no station ticket was queued. Assign a print station on the category or dish in Menu settings.',
    printEnqueueFailed: 'Order saved, but sending to the print queue failed. Check Print assistant.',
    printEnqueueRateLimited: 'Too many print requests; please try again in a minute.',
    waitingForBuffet: 'Please wait: staff must post buffet for this table before you can order dishes.',
    tableGuestsCap: '{guests} guests',
    buffetRequired: 'This table is not open for ordering yet. Ask staff to post buffet first.',
    sushiLimitHint: 'Includes {perPerson}/person; overage €{price} each. Ask staff to order more.',
    perPersonLimitReached: 'Included limit reached. Ask staff to add more (overage price).',
    limitedItemNeedsHeadcount: 'Staff must set the table headcount before ordering this dish.',
    menuItemOffTimeSlot: 'This dish is not served at this time. Refresh the menu and try again.',
    staffOverageConfirmTitle: 'Confirm overage price',
    staffOverageFirstCrossMessage:
      '"{name}" will include {qty} at overage €{price} each at checkout (subtotal €{subtotal}). Continue?',
    staffOverageMoreToast:
      '"{name}": +{qty} will be charged at overage €{price} each at checkout.',
    staffOverageSubmitTitle: 'Confirm order with overage',
    staffOverageSubmitIntro: 'At checkout, this order will charge overage for:',
    staffOverageSubmitLine: '• {name}: {qty} × €{price} = €{subtotal}',
    staffOverageConfirm: 'Confirm',
    staffOverageCancel: 'Cancel',
    subcategoryAll: 'All',
    recommended: 'Recommended',
    dishSearchPlaceholder: 'Code or dish name',
    dishSearchClear: 'Clear search',
    dishSearchAria: 'Search dish by code or name',
    dishSearchNoResults: 'No dishes found',
    catalogLoading: 'Loading menu…',
    cartTitle: 'Cart',
    cartTotalLabel: 'Total',
    cartClear: 'Clear',
    cartClearConfirmTitle: 'Clear the cart?',
    cartClearConfirmMessage: 'All items not yet ordered will be removed. This cannot be undone.',
    cartClearConfirm: 'Clear',
    cartClearCancel: 'Cancel',
    cartRemoveLineAria: 'Remove this item',
    cartNotePlaceholder: 'Notes (e.g. less salt, no onion)',
    itemAdd: '+ Add',
    itemSoldOut: 'Sold out',
    itemQtyEditAria: '{qty} in cart, change quantity',
    itemDecreaseAria: 'Decrease quantity',
    itemIncreaseAria: 'Increase quantity',
    noQuickNotes: 'No quick notes configured for this dish.',
    itemDetailClose: 'Close',
    itemDetailPrevDish: 'Previous dish',
    itemDetailNextDish: 'Next dish',
    itemOpenDetailAria: 'View details for {name}',
    itemFree: 'Free',
    itemBadgeRound: 'Table round',
    itemBadgePaid: 'Order now',
    itemAllergensTitle: 'Allergens',
    itemAllergensUnmarked: 'Unmarked (not allergen-free)',
    itemVegetarianBadge: 'Vegetarian',
    itemDetailNotesTitle: 'Notes',
    dietaryFilterVegetarian: 'Veg.',
    dietaryFilterAllergen: 'Allergens',
    dietaryFilterAllergenCount: 'Allergens · {n}',
    dietaryFilterAllergenTitle: 'Avoid allergens',
    dietaryFilterAllergenHint:
      'Hides only dishes the restaurant marked as containing the allergen; unmarked dishes stay visible (unmarked ≠ allergen-free).',
    dietaryFilterAllergenClear: 'Clear',
    dietaryFilterAllergenDone: 'Done',
    itemDetailDescriptionTitle: 'Description',
    itemDetailDescriptionEmpty: 'No description for this dish yet.',
    itemDetailAddToRound: 'Add to round',
    itemDetailAddToCart: 'Add to cart',
    itemDetailDone: 'Done',
    itemDetailChoicesTitle: 'Choices',
    itemDetailRelatedDishesTitle: 'Add-ons',
    itemDetailRelatedDishesOptional: 'Optional',
    itemDetailRelatedDishesRequired: 'Required: pick at least one',
  },
  zh: {
    table: '桌号',
    takeawayBadge: '外卖',
    noItems: '此分类暂无菜品',
    orderedTitle: '已点菜品',
    orderedDrawerTitle: '已点菜品 ({count})',
    orderedSubmittedHint: '已提交的菜品如需修改，请联系服务员',
    noOrders: '还没有提交订单',
    orderedCount: '已点 {count} 份',
    viewOrdered: '查看已点',
    continueOrdering: '继续点餐',
    placeOrder: '去下单',
    viewBillLink: '查看账单',
    billDisabledHint: '当前餐次正在结账，暂时不能加菜',
    individualCalledHint: '你已呼叫结账，暂时不能点单。需要加菜请联系服务员。',
    submitCooldownWait: '请等待 {seconds} 秒',
    orderSuccess: '下单成功！',
    demoMode: '演示模式 · 数据仅供展示，订单不会真实提交',
    freeSignup: '店主登录',
    demoToastTitle: '这是演示模式',
    demoToastDesc: '真实场景中，厨房会立刻收到您的订单。',
    submitFailed: '提交失败，请重试',
    submitRateLimited: '下单过于频繁，请稍后再试',
    orderStopTitle: '已停止接单',
    orderStopBody: '本店的工作时间为 {hours}，{stop} 后停止接单，敬请谅解',
    orderStopDismiss: '知道了',
    buffetChangedRetry: '这桌刚换了套餐，价格已更新，请再提交一次',
    demoStep: '第 1/3 步：在顾客端完成下单。',
    demoOpenKitchen: '打开后厨视图',
    demoOpenWaiter: '打开服务员看板',
    demoBackHub: '返回演示首页',
    viewCart: '查看购物车',
    footerTotal: '合计：',
    locationNotSupported: '当前设备不支持定位，无法点餐',
    locationPermissionDenied: '请允许定位权限后再点餐',
    locationCheckFailed: '暂时无法获取当前位置，请重试',
    locationTooFar: '请到店后再点餐',
    locationPromptModalTitle: '需要确认您在店内',
    locationPromptRetryAction: '允许定位并继续下单',
    locationPromptRelocateAction: '重新定位并下单',
    locationPromptCancel: '关闭',
    locationPromptTooFarDetail:
      '当前距离门店约 {distance} 米，本店需在 {radius} 米范围内下单。如您已在店内，请点下方按钮重新定位。',
    locationPromptTooFarNoDetail:
      '如您已在店内，请点击下方按钮重新获取当前位置。',
    locationPromptDeniedIntro:
      '由于手机浏览器会记住拒绝选择，刷新不会再弹窗。请按下面步骤开启，切回本页会自动继续：',
    locationPromptCheckFailedHint:
      '请确认手机下拉栏里的「定位服务 / GPS」已打开，或连上店内 Wi-Fi 后点击重试。',
    locationPromptAutoReturnHint:
      '去设置打开定位后切回本页，会自动重新检测并提交订单。',
    locationPromptGuideIosSafari:
      '1. 点浏览器地址栏左侧的「大小 / 网站图标」\n2. 点「网站设置」\n3. 将「位置」改为「允许」（若仍不行，请检查手机「设置 → 隐私与安全性 → 定位服务 → Safari 网站」是否为「使用 App 期间」）',
    locationPromptGuideIosOther:
      '1. 打开手机「设置 → 隐私与安全性 → 定位服务」\n2. 找到当前使用的浏览器，开启定位权限\n3. 切回本页即可自动继续下单',
    locationPromptGuideAndroidChrome:
      '1. 点浏览器地址栏左侧的「锁 / 设置图标」\n2. 点「权限 → 位置信息」并开启\n3. 同时确认手机顶部下拉栏里的「位置信息 / GPS」总开关已打开',
    locationPromptGuideWechat:
      '1. 点右上角「…」选择「在默认浏览器中打开」\n2. 或在手机系统设置中开启微信定位权限后再回来点餐',
    locationPromptGuideOther:
      '1. 在浏览器地址栏图标中允许本站定位，并确认手机系统定位已开启\n2. 切回本页或点击下方按钮重试',
    printEnqueueNoStation:
      '订单已保存，但未打出品联：请在「菜单管理 → 出品档口」定义档口，并在分类或菜品上绑定。',
    printEnqueueFailed: '订单已保存，但送入打印队列失败，请检查打印助手与代理。',
    printEnqueueRateLimited: '打印请求过于频繁，请稍后再试。',
    waitingForBuffet: '请稍候：服务员需先为本桌登记自助餐后，方可点菜。',
    tableGuestsCap: '本桌 {guests} 人',
    buffetRequired: '本桌尚未开台，请先请服务员登记自助餐。',
    sushiLimitHint: '含每人 {perPerson} 份；超出每份 €{price}。超额请找员工代点。',
    perPersonLimitReached: '已达免费额度。超额请找员工代点（按超额价）。',
    limitedItemNeedsHeadcount: '请先登记本桌人数后再点此限量菜。',
    menuItemOffTimeSlot: '该菜品不在本时段供应，请刷新菜单后重试。',
    staffOverageConfirmTitle: '确认超额计价',
    staffOverageFirstCrossMessage:
      '「{name}」结账时将有 {qty} 份按超额价 €{price}/份计费（小计 €{subtotal}）。确认继续？',
    staffOverageMoreToast:
      '「{name}」再增 {qty} 份，结账时将按超额价 €{price}/份计费',
    staffOverageSubmitTitle: '确认提交（含结账收费份）',
    staffOverageSubmitIntro: '结账时将按超额价收取：',
    staffOverageSubmitLine: '• {name}：{qty} 份 × €{price} = €{subtotal}',
    staffOverageConfirm: '确认',
    staffOverageCancel: '取消',
    subcategoryAll: '全部',
    recommended: '推荐',
    dishSearchPlaceholder: '搜编码或菜名',
    dishSearchClear: '清除搜索',
    dishSearchAria: '按编码或菜名搜索菜品',
    dishSearchNoResults: '没有找到相关菜品',
    catalogLoading: '正在加载菜单…',
    cartTitle: '购物车',
    cartTotalLabel: '合计',
    cartClear: '清空',
    cartClearConfirmTitle: '清空购物车？',
    cartClearConfirmMessage: '将移除当前全部未下单菜品，此操作不可撤销。',
    cartClearConfirm: '清空',
    cartClearCancel: '取消',
    cartRemoveLineAria: '删除此菜',
    cartNotePlaceholder: '备注（如：少盐、不要洋葱）',
    itemAdd: '+ 加入',
    itemSoldOut: '已售完',
    itemQtyEditAria: '已加 {qty} 份，修改数量',
    itemDecreaseAria: '减少一份',
    itemIncreaseAria: '增加一份',
    noQuickNotes: '该菜品暂无快捷备注，请直接输入。',
    itemDetailClose: '关闭',
    itemDetailPrevDish: '上一道菜',
    itemDetailNextDish: '下一道菜',
    itemOpenDetailAria: '查看{name}详情',
    itemFree: '免费',
    itemBadgeRound: '同桌轮次',
    itemBadgePaid: '即时下单',
    itemAllergensTitle: '过敏源',
    itemAllergensUnmarked: '未标注（不等于无过敏源）',
    itemVegetarianBadge: '素食',
    itemDetailNotesTitle: '备注',
    dietaryFilterVegetarian: '素食',
    dietaryFilterAllergen: '过敏源',
    dietaryFilterAllergenCount: '过敏源 · {n}',
    dietaryFilterAllergenTitle: '避开过敏源',
    dietaryFilterAllergenHint:
      '只隐藏店家已标注「含有」所选过敏源的菜；未标注的菜仍会显示（未标注 ≠ 无过敏源）。',
    dietaryFilterAllergenClear: '清空',
    dietaryFilterAllergenDone: '完成',
    itemDetailDescriptionTitle: '菜品描述',
    itemDetailDescriptionEmpty: '暂无描述',
    itemDetailAddToRound: '加入本轮',
    itemDetailAddToCart: '加入购物车',
    itemDetailDone: '完成',
    itemDetailChoicesTitle: '口味',
    itemDetailRelatedDishesTitle: '加料',
    itemDetailRelatedDishesOptional: '可选',
    itemDetailRelatedDishesRequired: '必选：至少选一种',
  },
  es: {
    table: 'Mesa',
    takeawayBadge: 'Para llevar',
    noItems: 'No hay platos en esta categoría',
    orderedTitle: 'Ya pedido',
    orderedDrawerTitle: 'Ya pedido ({count})',
    orderedSubmittedHint: 'Los platos ya enviados solo los puede modificar el personal.',
    noOrders: 'Todavía no has enviado ningún pedido',
    orderedCount: '{count} plato(s)',
    viewOrdered: 'Ver lo pedido',
    continueOrdering: 'Pedir más',
    placeOrder: 'Enviar pedido',
    viewBillLink: 'Ver cuenta',
    billDisabledHint: 'Esta mesa está cerrando la cuenta. Ahora no se pueden añadir platos.',
    individualCalledHint: 'Has pedido la cuenta, por eso no puedes pedir ahora. Si necesitas añadir platos, avisa a un camarero.',
    submitCooldownWait: 'Espera {seconds} s',
    orderSuccess: '¡Pedido enviado!',
    demoMode: 'Modo demo · los datos son solo de muestra, el pedido no se envía',
    freeSignup: 'Acceso del propietario',
    demoToastTitle: 'Modo demostración',
    demoToastDesc: 'En un local real, la cocina recibe tu pedido al instante.',
    submitFailed: 'No se ha podido enviar el pedido. Inténtalo de nuevo.',
    submitRateLimited: 'Demasiados pedidos seguidos; inténtalo de nuevo en un momento.',
    orderStopTitle: 'Pedidos cerrados',
    orderStopBody:
      'Nuestro horario es {hours}. Despues de las {stop} no aceptamos mas pedidos. Gracias por su comprension.',
    orderStopDismiss: 'Entendido',
    buffetChangedRetry: 'La mesa cambió de bufé; los precios se han actualizado. Envía de nuevo.',
    demoStep: 'Paso 1/3: haz el pedido desde la vista del cliente.',
    demoOpenKitchen: 'Abrir vista de cocina',
    demoOpenWaiter: 'Abrir panel de sala',
    demoBackHub: 'Volver al inicio de la demo',
    viewCart: 'Ver carrito',
    footerTotal: 'Total:',
    locationNotSupported: 'Este dispositivo no admite ubicación. No se puede pedir aquí.',
    locationPermissionDenied: 'Permite el acceso a la ubicación para pedir en este restaurante.',
    locationCheckFailed: 'No se pudo obtener tu ubicación. Inténtalo de nuevo.',
    locationTooFar: 'Vuelve al restaurante para pedir.',
    locationPromptModalTitle: 'Confirma que estás en el restaurante',
    locationPromptRetryAction: 'Permitir ubicación y continuar',
    locationPromptRelocateAction: 'Comprobar ubicación de nuevo',
    locationPromptCancel: 'Cerrar',
    locationPromptTooFarDetail:
      'Tu distancia estimada es de {distance} m (límite del restaurante: {radius} m). Si ya estás dentro, pulsa abajo para comprobar de nuevo.',
    locationPromptTooFarNoDetail:
      'Si ya estás en el restaurante, pulsa abajo para actualizar tu ubicación.',
    locationPromptDeniedIntro:
      'El navegador recuerda el rechazo, así que recargar no volverá a pedir permiso. Actívalo abajo; al volver a esta página continuará automáticamente:',
    locationPromptCheckFailedHint:
      'Comprueba que el GPS / Ubicación del móvil esté activado o conéctate al Wi-Fi del restaurante e inténtalo de nuevo.',
    locationPromptAutoReturnHint:
      'Al activar la ubicación y volver a esta página, se comprobará y enviará el pedido automáticamente.',
    locationPromptGuideIosSafari:
      '1. Toca el icono a la izquierda de la barra de direcciones (aA / ajustes)\n2. Entra en "Ajustes del sitio web"\n3. Cambia "Ubicación" a "Permitir" (revisa también Ajustes del iPhone → Privacidad → Localización → Sitios web de Safari)',
    locationPromptGuideIosOther:
      '1. Abre Ajustes del iPhone → Privacidad y seguridad → Localización\n2. Permite el acceso a la ubicación para este navegador\n3. Vuelve a esta página para continuar automáticamente',
    locationPromptGuideAndroidChrome:
      '1. Toca el icono a la izquierda de la barra de direcciones\n2. Entra en "Permisos" → "Ubicación"\n3. Actívalo y verifica que el GPS del móvil esté encendido',
    locationPromptGuideWechat:
      '1. Toca "..." arriba a la derecha y elige "Abrir en el navegador"\n2. O activa la ubicación para la app en los ajustes del móvil y vuelve aquí',
    locationPromptGuideOther:
      '1. Permite la ubicación en los ajustes del navegador y del móvil\n2. Vuelve a esta página o pulsa abajo para reintentar',
    printEnqueueNoStation:
      'Pedido guardado, pero no se ha enviado ningún ticket de partida: asigna una impresora de partida a la categoría o al plato en Ajustes del menú.',
    printEnqueueFailed:
      'Pedido guardado, pero falló el envío a la cola de impresión. Revisa el asistente de impresión.',
    printEnqueueRateLimited: 'Demasiadas solicitudes de impresión; inténtalo de nuevo en un minuto.',
    waitingForBuffet:
      'Espera un momento: el personal debe registrar el bufé de esta mesa antes de pedir platos.',
    tableGuestsCap: '{guests} personas',
    buffetRequired:
      'Esta mesa aún no está abierta para pedidos. Pide al personal que registre el bufé.',
    sushiLimitHint:
      'Incluye {perPerson} por persona; cada extra €{price}. Pide al personal para superar el límite.',
    perPersonLimitReached:
      'Has alcanzado el límite incluido. Pide al personal que añada más (precio de extra).',
    limitedItemNeedsHeadcount:
      'El personal debe registrar el número de comensales antes de pedir este plato.',
    menuItemOffTimeSlot: 'Este plato no se sirve en este horario. Actualiza el menú e inténtalo de nuevo.',
    staffOverageConfirmTitle: 'Confirmar precio de extra',
    staffOverageFirstCrossMessage:
      '«{name}» incluirá {qty} unidad(es) a €{price} cada una como extra al cerrar la cuenta (subtotal €{subtotal}). ¿Continuar?',
    staffOverageMoreToast:
      '«{name}»: +{qty} se cobrarán a €{price} cada una como extra al cerrar la cuenta.',
    staffOverageSubmitTitle: 'Confirmar pedido con extras',
    staffOverageSubmitIntro: 'Al cerrar la cuenta se cobrará precio de extra por:',
    staffOverageSubmitLine: '• {name}: {qty} × €{price} = €{subtotal}',
    staffOverageConfirm: 'Confirmar',
    staffOverageCancel: 'Cancelar',
    subcategoryAll: 'Todo',
    recommended: 'Recomendados',
    dishSearchPlaceholder: 'Código o nombre del plato',
    dishSearchClear: 'Borrar búsqueda',
    dishSearchAria: 'Buscar plato por código o nombre',
    dishSearchNoResults: 'No se encontraron platos',
    catalogLoading: 'Cargando la carta…',
    cartTitle: 'Carrito',
    cartTotalLabel: 'Total',
    cartClear: 'Vaciar',
    cartClearConfirmTitle: '¿Vaciar el carrito?',
    cartClearConfirmMessage: 'Se eliminarán todos los platos aún no pedidos. Esta acción no se puede deshacer.',
    cartClearConfirm: 'Vaciar',
    cartClearCancel: 'Cancelar',
    cartRemoveLineAria: 'Eliminar este plato',
    cartNotePlaceholder: 'Notas (p. ej. poca sal, sin cebolla)',
    itemAdd: '+ Añadir',
    itemSoldOut: 'Agotado',
    itemQtyEditAria: '{qty} en el carrito, cambiar cantidad',
    itemDecreaseAria: 'Reducir cantidad',
    itemIncreaseAria: 'Aumentar cantidad',
    noQuickNotes: 'Este plato no tiene notas rápidas; escríbelas aquí.',
    itemDetailClose: 'Cerrar',
    itemDetailPrevDish: 'Plato anterior',
    itemDetailNextDish: 'Siguiente plato',
    itemOpenDetailAria: 'Ver detalles de {name}',
    itemFree: 'Gratis',
    itemBadgeRound: 'Ronda de la mesa',
    itemBadgePaid: 'Pedido inmediato',
    itemAllergensTitle: 'Alérgenos',
    itemAllergensUnmarked: 'Sin marcar (no significa sin alérgenos)',
    itemVegetarianBadge: 'Vegetariano',
    itemDetailNotesTitle: 'Notas',
    dietaryFilterVegetarian: 'Veg.',
    dietaryFilterAllergen: 'Alérgenos',
    dietaryFilterAllergenCount: 'Alérgenos · {n}',
    dietaryFilterAllergenTitle: 'Evitar alérgenos',
    dietaryFilterAllergenHint:
      'Solo oculta platos que el restaurante marcó como con el alérgeno; sin marcar siguen visibles (sin marcar ≠ sin alérgeno).',
    dietaryFilterAllergenClear: 'Vaciar',
    dietaryFilterAllergenDone: 'Listo',
    itemDetailDescriptionTitle: 'Descripción',
    itemDetailDescriptionEmpty: 'Sin descripción para este plato.',
    itemDetailAddToRound: 'Añadir a la ronda',
    itemDetailAddToCart: 'Añadir al carrito',
    itemDetailDone: 'Listo',
    itemDetailChoicesTitle: 'Opciones',
    itemDetailRelatedDishesTitle: 'Extras',
    itemDetailRelatedDishesOptional: 'Opcional',
    itemDetailRelatedDishesRequired: 'Obligatorio: elija al menos uno',
  },
  fr: {
    table: 'Table',
    takeawayBadge: 'À emporter',
    noItems: 'Aucun plat dans cette catégorie',
    orderedTitle: 'Déjà commandé',
    orderedDrawerTitle: 'Déjà commandé ({count})',
    orderedSubmittedHint:
      'Les plats déjà envoyés ne peuvent être modifiés que par le personnel.',
    noOrders: 'Aucune commande envoyée pour le moment',
    orderedCount: '{count} plat(s)',
    viewOrdered: 'Voir la commande',
    continueOrdering: 'Commander encore',
    placeOrder: 'Envoyer la commande',
    viewBillLink: 'Voir l’addition',
    billDisabledHint:
      'Cette table est en cours d’encaissement. Impossible d’ajouter des plats pour le moment.',
    individualCalledHint: 'Vous avez demandé l’addition : la commande est suspendue. Pour ajouter des plats, demandez à un serveur.',
    submitCooldownWait: 'Patientez {seconds} s',
    orderSuccess: 'Commande envoyée !',
    demoMode: 'Mode démo · données fictives, la commande ne sera pas envoyée',
    freeSignup: 'Connexion gérant',
    demoToastTitle: 'Mode démonstration',
    demoToastDesc: 'En conditions réelles, la cuisine reçoit votre commande immédiatement.',
    submitFailed: 'Échec de l’envoi de la commande, veuillez réessayer.',
    submitRateLimited: 'Trop de commandes envoyées ; réessayez dans un instant.',
    orderStopTitle: 'Commandes fermées',
    orderStopBody:
      'Nos horaires sont {hours}. Après {stop}, nous n’acceptons plus de commandes. Merci de votre compréhension.',
    orderStopDismiss: 'Compris',
    buffetChangedRetry: 'La table a changé de buffet ; les prix ont été mis à jour. Renvoyez la commande.',
    demoStep: 'Étape 1/3 : passez commande depuis la vue client.',
    demoOpenKitchen: 'Ouvrir la vue cuisine',
    demoOpenWaiter: 'Ouvrir le tableau de salle',
    demoBackHub: 'Retour à l’accueil de la démo',
    viewCart: 'Voir le panier',
    footerTotal: 'Total :',
    locationNotSupported:
      'Cet appareil ne prend pas en charge la localisation. Commande impossible ici.',
    locationPermissionDenied:
      'Autorisez l’accès à la localisation pour commander dans ce restaurant.',
    locationCheckFailed:
      'Impossible d’obtenir votre position. Veuillez réessayer.',
    locationTooFar: 'Venez au restaurant pour commander.',
    locationPromptModalTitle: 'Confirmez votre présence au restaurant',
    locationPromptRetryAction: 'Autoriser la position et continuer',
    locationPromptRelocateAction: 'Vérifier la position',
    locationPromptCancel: 'Fermer',
    locationPromptTooFarDetail:
      'Distance estimée : {distance} m (zone autorisée : {radius} m). Si vous êtes dans le restaurant, appuyez ci-dessous pour vérifier à nouveau.',
    locationPromptTooFarNoDetail:
      'Si vous êtes dans le restaurant, appuyez ci-dessous pour actualiser votre position.',
    locationPromptDeniedIntro:
      'Le navigateur mémorise le refus : recharger la page ne redemandera pas l’autorisation. Activez-la ci-dessous — au retour, la commande reprendra automatiquement :',
    locationPromptCheckFailedHint:
      'Vérifiez que la localisation / le GPS de votre téléphone est activé ou connectez-vous au Wi-Fi du restaurant et réessayez.',
    locationPromptAutoReturnHint:
      'Une fois la localisation activée, revenez sur cette page pour valider et envoyer automatiquement.',
    locationPromptGuideIosSafari:
      '1. Touchez l’icône à gauche de la barre d’adresse (aA / réglages)\n2. Touchez « Réglages du site web »\n3. Passez « Position » sur « Autoriser » (vérifiez aussi Réglages iPhone → Confidentialité → Service de localisation → Sites web Safari)',
    locationPromptGuideIosOther:
      '1. Ouvrez Réglages iPhone → Confidentialité → Service de localisation\n2. Autorisez la position pour ce navigateur\n3. Revenez sur cette page pour continuer automatiquement',
    locationPromptGuideAndroidChrome:
      '1. Touchez l’icône à gauche de la barre d’adresse\n2. Ouvrez « Autorisations » → « Position »\n3. Activez l’accès et vérifiez que le GPS du téléphone est allumé',
    locationPromptGuideWechat:
      '1. Touchez « ... » en haut à droite puis « Ouvrir dans le navigateur »\n2. Ou autorisez la localisation pour cette application dans les réglages du téléphone',
    locationPromptGuideOther:
      '1. Autorisez la localisation dans les réglages du navigateur et du téléphone\n2. Revenez sur cette page ou appuyez ci-dessous pour réessayer',
    printEnqueueNoStation:
      'Commande enregistrée, mais aucun bon de poste n’a été mis en file : associez un poste d’impression à la catégorie ou au plat dans les réglages du menu.',
    printEnqueueFailed:
      'Commande enregistrée, mais l’envoi vers la file d’impression a échoué. Vérifiez l’assistant d’impression.',
    printEnqueueRateLimited: 'Trop de demandes d’impression ; réessayez dans une minute.',
    waitingForBuffet:
      'Un instant : le personnel doit enregistrer le buffet de cette table avant toute commande.',
    tableGuestsCap: '{guests} personnes',
    buffetRequired:
      'Cette table n’est pas encore ouverte. Demandez au personnel d’enregistrer le buffet.',
    sushiLimitHint:
      'Comprend {perPerson}/personne ; supplément €{price} la pièce. Demandez au personnel pour aller au-delà.',
    perPersonLimitReached:
      'Limite incluse atteinte. Demandez au personnel d’en ajouter (prix supplément).',
    limitedItemNeedsHeadcount:
      'Le personnel doit saisir le nombre de couverts avant de commander ce plat.',
    menuItemOffTimeSlot: 'Ce plat n’est pas servi à cette heure. Actualisez le menu et réessayez.',
    staffOverageConfirmTitle: 'Confirmer le prix supplément',
    staffOverageFirstCrossMessage:
      '« {name} » comptera {qty} pièce(s) au supplément de €{price} l’unité à l’encaissement (sous-total €{subtotal}). Continuer ?',
    staffOverageMoreToast:
      '« {name} » : +{qty} seront facturées au supplément de €{price} l’unité à l’encaissement.',
    staffOverageSubmitTitle: 'Confirmer la commande avec supplément',
    staffOverageSubmitIntro: 'À l’encaissement, un supplément sera facturé pour :',
    staffOverageSubmitLine: '• {name} : {qty} × €{price} = €{subtotal}',
    staffOverageConfirm: 'Confirmer',
    staffOverageCancel: 'Annuler',
    subcategoryAll: 'Tout',
    recommended: 'Recommandés',
    dishSearchPlaceholder: 'Code ou nom du plat',
    dishSearchClear: 'Effacer la recherche',
    dishSearchAria: 'Rechercher un plat par code ou nom',
    dishSearchNoResults: 'Aucun plat trouvé',
    catalogLoading: 'Chargement de la carte…',
    cartTitle: 'Panier',
    cartTotalLabel: 'Total',
    cartClear: 'Vider',
    cartClearConfirmTitle: 'Vider le panier ?',
    cartClearConfirmMessage: 'Tous les plats non encore commandés seront retirés. Cette action est irréversible.',
    cartClearConfirm: 'Vider',
    cartClearCancel: 'Annuler',
    cartRemoveLineAria: 'Retirer ce plat',
    cartNotePlaceholder: 'Notes (ex. : peu de sel, sans oignon)',
    itemAdd: '+ Ajouter',
    itemSoldOut: 'Épuisé',
    itemQtyEditAria: '{qty} dans le panier, modifier la quantité',
    itemDecreaseAria: 'Diminuer la quantité',
    itemIncreaseAria: 'Augmenter la quantité',
    noQuickNotes: 'Pas de notes rapides pour ce plat ; saisissez-les ici.',
    itemDetailClose: 'Fermer',
    itemDetailPrevDish: 'Plat précédent',
    itemDetailNextDish: 'Plat suivant',
    itemOpenDetailAria: 'Voir les détails de {name}',
    itemFree: 'Gratuit',
    itemBadgeRound: 'Tour de table',
    itemBadgePaid: 'Commande immédiate',
    itemAllergensTitle: 'Allergènes',
    itemAllergensUnmarked: 'Non renseigné (pas « sans allergène »)',
    itemVegetarianBadge: 'Végétarien',
    itemDetailNotesTitle: 'Notes',
    dietaryFilterVegetarian: 'Vég.',
    dietaryFilterAllergen: 'Allergènes',
    dietaryFilterAllergenCount: 'Allergènes · {n}',
    dietaryFilterAllergenTitle: 'Éviter les allergènes',
    dietaryFilterAllergenHint:
      'N’affiche que les plats marqués comme contenant l’allergène ; non renseignés restent visibles (non renseigné ≠ sans allergène).',
    dietaryFilterAllergenClear: 'Effacer',
    dietaryFilterAllergenDone: 'OK',
    itemDetailDescriptionTitle: 'Description',
    itemDetailDescriptionEmpty: 'Pas encore de description pour ce plat.',
    itemDetailAddToRound: 'Ajouter au tour',
    itemDetailAddToCart: 'Ajouter au panier',
    itemDetailDone: 'Terminé',
    itemDetailChoicesTitle: 'Choix',
    itemDetailRelatedDishesTitle: 'Extras',
    itemDetailRelatedDishesOptional: 'Facultatif',
    itemDetailRelatedDishesRequired: 'Obligatoire : choisissez au moins un',
  },
  de: {
    table: 'Tisch',
    takeawayBadge: 'Mitnahme',
    noItems: 'Keine Gerichte in dieser Kategorie',
    orderedTitle: 'Bestellt',
    orderedDrawerTitle: 'Bestellt ({count})',
    orderedSubmittedHint: 'Bereits abgeschickte Gerichte kann nur das Servicepersonal ändern.',
    noOrders: 'Noch keine Bestellung abgeschickt',
    orderedCount: '{count} Gericht(e)',
    viewOrdered: 'Bestellung ansehen',
    continueOrdering: 'Weiter bestellen',
    placeOrder: 'Bestellung abschicken',
    viewBillLink: 'Rechnung ansehen',
    billDisabledHint:
      'Dieser Tisch wird gerade abgerechnet. Es können vorerst keine Gerichte hinzugefügt werden.',
    individualCalledHint: 'Sie haben die Rechnung angefordert, Bestellen ist pausiert. Bitte Personal rufen, wenn Sie noch Gerichte möchten.',
    submitCooldownWait: 'Bitte {seconds} s warten',
    orderSuccess: 'Bestellung aufgegeben!',
    demoMode: 'Demomodus · Daten dienen nur zur Anzeige, es wird nichts bestellt',
    freeSignup: 'Inhaber-Login',
    demoToastTitle: 'Demomodus',
    demoToastDesc: 'Im echten Betrieb erhält die Küche Ihre Bestellung sofort.',
    submitFailed: 'Bestellung konnte nicht gesendet werden. Bitte erneut versuchen.',
    submitRateLimited: 'Zu viele Bestellungen; bitte in einem Moment erneut versuchen.',
    orderStopTitle: 'Keine Bestellungen mehr',
    orderStopBody:
      'Unsere Öffnungszeiten sind {hours}. Nach {stop} nehmen wir keine Bestellungen mehr an. Vielen Dank für Ihr Verständnis.',
    orderStopDismiss: 'Verstanden',
    buffetChangedRetry: 'Der Tisch hat das Buffet gewechselt; die Preise wurden aktualisiert. Bitte erneut senden.',
    demoStep: 'Schritt 1/3: In der Gastansicht bestellen.',
    demoOpenKitchen: 'Küchenansicht öffnen',
    demoOpenWaiter: 'Service-Board öffnen',
    demoBackHub: 'Zurück zur Demo-Übersicht',
    viewCart: 'Warenkorb ansehen',
    footerTotal: 'Summe:',
    locationNotSupported:
      'Dieses Gerät unterstützt keine Standortbestimmung. Bestellen ist hier nicht möglich.',
    locationPermissionDenied:
      'Bitte Standortzugriff erlauben, um in diesem Restaurant zu bestellen.',
    locationCheckFailed:
      'Ihr Standort konnte nicht ermittelt werden. Bitte versuchen Sie es erneut.',
    locationTooFar: 'Bitte bestellen Sie im Restaurant.',
    locationPromptModalTitle: 'Bestätigen Sie, dass Sie im Restaurant sind',
    locationPromptRetryAction: 'Standort erlauben & fortfahren',
    locationPromptRelocateAction: 'Standort erneut prüfen',
    locationPromptCancel: 'Schließen',
    locationPromptTooFarDetail:
      'Geschätzte Entfernung: {distance} m (erlaubter Bereich: {radius} m). Wenn Sie bereits im Restaurant sind, tippen Sie unten auf Erneut prüfen.',
    locationPromptTooFarNoDetail:
      'Wenn Sie im Restaurant sind, tippen Sie unten, um Ihren Standort erneut abzurufen.',
    locationPromptDeniedIntro:
      'Der Browser merkt sich die Ablehnung, daher erscheint beim Neuladen kein Dialog. Aktivieren Sie den Standort unten — bei Rückkehr geht es automatisch weiter:',
    locationPromptCheckFailedHint:
      'Stellen Sie sicher, dass GPS / Standortdienste auf Ihrem Smartphone aktiviert sind, oder verbinden Sie sich mit dem Restaurant-WLAN.',
    locationPromptAutoReturnHint:
      'Nach dem Aktivieren in den Einstellungen einfach zu dieser Seite zurückkehren — die Prüfung startet automatisch.',
    locationPromptGuideIosSafari:
      '1. Tippen Sie links in der Adressleiste auf das Symbol (aA / Seiteneinstellungen)\n2. Öffnen Sie „Website-Einstellungen“\n3. Stellen Sie „Standort“ auf „Erlauben“ (prüfen Sie ggf. iPhone-Einstellungen → Datenschutz → Ortungsdienste → Safari-Websites)',
    locationPromptGuideIosOther:
      '1. Öffnen Sie iPhone-Einstellungen → Datenschutz & Sicherheit → Ortungsdienste\n2. Erlauben Sie den Standort für diesen Browser\n3. Kehren Sie zu dieser Seite zurück, um automatisch fortzufahren',
    locationPromptGuideAndroidChrome:
      '1. Tippen Sie links neben der Adressleiste auf das Symbol\n2. Öffnen Sie „Berechtigungen“ → „Standort“\n3. Aktivieren Sie den Zugriff und prüfen Sie, ob GPS am Telefon eingeschaltet ist',
    locationPromptGuideWechat:
      '1. Tippen Sie oben rechts auf „...“ und wählen Sie „Im Browser öffnen“\n2. Oder aktivieren Sie den Standort für diese App in den Telefoneinstellungen',
    locationPromptGuideOther:
      '1. Erlauben Sie den Standortzugriff im Browser (Symbol in der Adressleiste) und in den Telefoneinstellungen\n2. Kehren Sie zurück oder tippen Sie unten auf Erneut versuchen',
    printEnqueueNoStation:
      'Bestellung gespeichert, aber kein Stationsbon erstellt: Weisen Sie der Kategorie oder dem Gericht in den Menü-Einstellungen eine Druckstation zu.',
    printEnqueueFailed:
      'Bestellung gespeichert, aber die Übergabe an die Druckwarteschlange ist fehlgeschlagen. Prüfen Sie den Druckassistenten.',
    printEnqueueRateLimited: 'Zu viele Druckaufträge; bitte in einer Minute erneut versuchen.',
    waitingForBuffet:
      'Bitte warten: Das Personal muss zuerst das Buffet für diesen Tisch erfassen.',
    tableGuestsCap: '{guests} Gäste',
    buffetRequired:
      'Dieser Tisch ist noch nicht geöffnet. Bitten Sie das Personal, das Buffet zu erfassen.',
    sushiLimitHint:
      'Inklusive {perPerson} pro Person; jedes weitere €{price}. Für mehr bitte das Personal fragen.',
    perPersonLimitReached:
      'Inklusivmenge erreicht. Für mehr bitte das Personal fragen (Aufpreis).',
    limitedItemNeedsHeadcount:
      'Das Personal muss zuerst die Personenzahl erfassen, bevor dieses Gericht bestellt wird.',
    menuItemOffTimeSlot: 'Dieses Gericht wird zu dieser Zeit nicht angeboten. Menü aktualisieren und erneut versuchen.',
    staffOverageConfirmTitle: 'Aufpreis bestätigen',
    staffOverageFirstCrossMessage:
      '„{name}“ enthält bei der Abrechnung {qty} Stück zum Aufpreis von €{price} je Stück (Zwischensumme €{subtotal}). Fortfahren?',
    staffOverageMoreToast:
      '„{name}“: +{qty} werden bei der Abrechnung mit €{price} je Stück berechnet.',
    staffOverageSubmitTitle: 'Bestellung mit Aufpreis bestätigen',
    staffOverageSubmitIntro: 'Bei der Abrechnung wird ein Aufpreis berechnet für:',
    staffOverageSubmitLine: '• {name}: {qty} × €{price} = €{subtotal}',
    staffOverageConfirm: 'Bestätigen',
    staffOverageCancel: 'Abbrechen',
    subcategoryAll: 'Alle',
    recommended: 'Empfohlen',
    dishSearchPlaceholder: 'Code oder Gerichtsname',
    dishSearchClear: 'Suche löschen',
    dishSearchAria: 'Gericht nach Code oder Name suchen',
    dishSearchNoResults: 'Keine Gerichte gefunden',
    catalogLoading: 'Karte wird geladen…',
    cartTitle: 'Warenkorb',
    cartTotalLabel: 'Summe',
    cartClear: 'Leeren',
    cartClearConfirmTitle: 'Warenkorb leeren?',
    cartClearConfirmMessage: 'Alle noch nicht bestellten Gerichte werden entfernt. Das kann nicht rückgängig gemacht werden.',
    cartClearConfirm: 'Leeren',
    cartClearCancel: 'Abbrechen',
    cartRemoveLineAria: 'Dieses Gericht entfernen',
    cartNotePlaceholder: 'Notiz (z. B. wenig Salz, ohne Zwiebel)',
    itemAdd: '+ Hinzufügen',
    itemSoldOut: 'Ausverkauft',
    itemQtyEditAria: '{qty} im Warenkorb, Menge ändern',
    itemDecreaseAria: 'Menge verringern',
    itemIncreaseAria: 'Menge erhöhen',
    noQuickNotes: 'Keine Schnellnotizen für dieses Gericht; bitte direkt eingeben.',
    itemDetailClose: 'Schließen',
    itemDetailPrevDish: 'Vorheriges Gericht',
    itemDetailNextDish: 'Nächstes Gericht',
    itemOpenDetailAria: 'Details zu {name} anzeigen',
    itemFree: 'Gratis',
    itemBadgeRound: 'Tischrunde',
    itemBadgePaid: 'Sofort bestellen',
    itemAllergensTitle: 'Allergene',
    itemAllergensUnmarked: 'Nicht gekennzeichnet (nicht allergenfrei)',
    itemVegetarianBadge: 'Vegetarisch',
    itemDetailNotesTitle: 'Notizen',
    dietaryFilterVegetarian: 'Veg.',
    dietaryFilterAllergen: 'Allergene',
    dietaryFilterAllergenCount: 'Allergene · {n}',
    dietaryFilterAllergenTitle: 'Allergene meiden',
    dietaryFilterAllergenHint:
      'Blendet nur Gerichte aus, die der Laden als allergenhaltig markiert hat; unmarkierte bleiben sichtbar (unmarkiert ≠ allergenfrei).',
    dietaryFilterAllergenClear: 'Leeren',
    dietaryFilterAllergenDone: 'Fertig',
    itemDetailDescriptionTitle: 'Beschreibung',
    itemDetailDescriptionEmpty: 'Noch keine Beschreibung für dieses Gericht.',
    itemDetailAddToRound: 'Zur Runde hinzufügen',
    itemDetailAddToCart: 'In den Warenkorb',
    itemDetailDone: 'Fertig',
    itemDetailChoicesTitle: 'Auswahl',
    itemDetailRelatedDishesTitle: 'Extras',
    itemDetailRelatedDishesOptional: 'Optional',
    itemDetailRelatedDishesRequired: 'Pflicht: mindestens eines wählen',
  },
};

/** Interpolate staff overage confirm/toast/submit copy ({name}, {qty}, {price}, {subtotal}). */
export function formatStaffOverageMessage(
  template: string,
  parts: { name: string; qty: number; price: number; subtotal?: number },
): string {
  const price = parts.price.toFixed(2);
  const subtotal = (parts.subtotal ?? parts.qty * parts.price).toFixed(2);
  return template
    .replace('{name}', parts.name)
    .replace('{qty}', String(parts.qty))
    .replace('{price}', price)
    .replace('{subtotal}', subtotal);
}

export function formatStaffSubmitOverageMessage(
  lines: Array<{ name: string; qty: number; price: number }>,
  messages: Pick<
    (typeof MENU_PAGE_MESSAGES)[Language],
    'staffOverageSubmitIntro' | 'staffOverageSubmitLine'
  >,
): string {
  const body = lines
    .map((line) => formatStaffOverageMessage(messages.staffOverageSubmitLine, line))
    .join('\n');
  return `${messages.staffOverageSubmitIntro}\n${body}`;
}

/** One toast copy path for sushi limit gate / append failures (incl. menu time slot refusal). */
export function messageForSushiLimitError(
  error: string,
  messages: Pick<
    (typeof MENU_PAGE_MESSAGES)[Language],
    'limitedItemNeedsHeadcount' | 'perPersonLimitReached' | 'menuItemOffTimeSlot' | 'submitFailed'
  >,
): string {
  if (error === 'menu_item_off_time_slot') return messages.menuItemOffTimeSlot;
  if (error === 'limited_item_requires_headcount') return messages.limitedItemNeedsHeadcount;
  if (error === 'per_person_limit_exceeded') return messages.perPersonLimitReached;
  return messages.submitFailed;
}
