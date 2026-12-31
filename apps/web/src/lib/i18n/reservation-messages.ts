import type { EmailFailureCode } from '@mesa/shared';
import type { UILanguage } from '@/lib/i18n';
import type { ReservationGuestLocale } from '@/lib/reservations/reservation-rules';

/**
 * Online reservation copy (guest page, dashboard 「订座」, settings «订座设置»).
 * Wording per docs/google-reservation-plan.zh.md: never «已预订 / 已确认» on the guest side;
 * the switch is called «在线订座». Hidden UI languages (es/fr/de) read English.
 */
export type ReservationMessages = {
  guest: {
    metaTitle: string;
    title: string;
    party: string;
    /** `{count}` */
    partyValue: string;
    /** `{count}` — shown when the store sets a minimum above 1, and as the below-minimum error. */
    minPartyNote: string;
    date: string;
    time: string;
    calendar: string;
    today: string;
    tomorrow: string;
    thisSaturday: string;
    thisSunday: string;
    largePartyHint: string;
    timeNote: string;
    pickDate: string;
    calendarLegend: string;
    decrease: string;
    increase: string;
    done: string;
    contactTitle: string;
    name: string;
    namePlaceholder: string;
    phone: string;
    dialCode: string;
    phonePlaceholder: string;
    phoneHint: string;
    email: string;
    note: string;
    notePlaceholder: string;
    noteTags: readonly string[];
    privacy: string;
    /** `{party}` `{date}` `{time}` */
    summary: string;
    summaryEmpty: string;
    submit: string;
    submitting: string;
    doneStatus: string;
    doneTitle: string;
    doneBody: string;
    doneParty: string;
    doneTime: string;
    donePhone: string;
    again: string;
    pausedTitle: string;
    pausedBody: string;
    errors: {
      slot: string;
      phoneLimit: string;
      unavailable: string;
      rateLimited: string;
      generic: string;
      name: string;
      phone: string;
      email: string;
    };
  };
  staff: {
    title: string;
    subtitle: string;
    online: string;
    onlineOpen: string;
    onlinePaused: string;
    pauseOnline: string;
    resumeOnline: string;
    pausedHint: string;
    newSection: string;
    empty: string;
    loadFailed: string;
    retry: string;
    /** `{count}` */
    partySize: string;
    status: Record<'new' | 'confirmed' | 'declined', string>;
    confirm: string;
    decline: string;
    reopen: string;
    call: string;
    whatsapp: string;
    merchantNote: string;
    notePlaceholder: string;
    saveNote: string;
    noteSaved: string;
    guestNote: string;
    scrubbed: string;
    /** `{source}` */
    source: string;
    /** `{name}` `{time}` */
    handledBy: string;
    /** `{time}` */
    createdAt: string;
    actionFailed: string;
    /** `{count}` */
    bannerText: string;
    bannerAction: string;
    today: string;
    tomorrow: string;
    soundLabel: string;
    filterAll: string;
    filterNew: string;
    filterConfirmed: string;
    filterDeclined: string;
    emailSent: string;
    emailFailed: string;
    emailErrors: Record<EmailFailureCode, string>;
    emailStatusSaveFailed: string;
    emailNotSendable: string;
    resendEmail: string;
    senderHint: string;
    missingLogoHint: string;
    uploadLogoLink: string;
    print: string;
    /** `{count}` */
    printDay: string;
    printDayDateAria: string;
    /** `{count}` `{guests}` */
    printDaySummary: string;
    printDayColTime: string;
    printDayColGuests: string;
    printDayColTable: string;
    printDayColName: string;
    printDayColPhone: string;
    printDayColStatus: string;
    printDayColNote: string;
    printPopupBlocked: string;
    /** `{time}` */
    printedAt: string;
    assignedTablesLabel: string;
    unassignedBadge: string;
    filterUnassigned: string;
    assignTables: string;
    changeTables: string;
    tabInbox: string;
    tabTimeline: string;
    pickerTitle: string;
    pickerSubtitle: string;
    pickerSuggested: string;
    pickerAllTables: string;
    pickerNoTables: string;
    pickerUngrouped: string;
    pickerSave: string;
    pickerClear: string;
    pickerCancel: string;
    pickerConflictLabel: string;
    pickerConflictError: string;
    pickerDeclinedError: string;
    pickerCapacitySummary: string;
    pickerDurationOverride: string;
    pickerDurationAutoBuffet: string;
    pickerDurationAutoDefault: string;
    pickerDurationMinutesSuffix: string;
    timelineUnassigned: string;
    timelineNoHours: string;
    timelineEmptyDay: string;
    timelinePrevDay: string;
    timelineNextDay: string;
    timelineTapToAssign: string;
    timelineSeats: string;
    suggestionSingle: string;
    suggestionComboSameGroup: string;
    suggestionComboMixed: string;
    suggestionWaste: string;
    suggestionExact: string;
    acceptAndAssign: string;
    pickerNotConfirmedError: string;
    timelineRangeAll: string;
    timelineRangeLunch: string;
    timelineRangeDinner: string;
    timelineBackToToday: string;
    timelineStatBookings: string;
    timelineStatGuests: string;
    timelineStatUnassigned: string;
    timelineComboTag: string;
    timelineZoneTables: string;
    timelineAllAssigned: string;
    timelineUpcomingDays: string;
    timelineUnassignedAll: string;
    newReservation: string;
    createTitle: string;
    createSourceLabel: string;
    createSourcePhone: string;
    createSourceWalkIn: string;
    createDate: string;
    createTime: string;
    createParty: string;
    createName: string;
    createNamePlaceholder: string;
    createPhone: string;
    createPhonePlaceholder: string;
    createEmail: string;
    createSendEmail: string;
    createNote: string;
    createNotePlaceholder: string;
    createTablesOptional: string;
    createSubmit: string;
    createConflictSavedToast: string;
    createErrors: {
      date: string;
      slot: string;
      party: string;
      name: string;
      phone: string;
      email: string;
      generic: string;
    };
  };
  calendar: { prevMonth: string; nextMonth: string };
  settings: {
    title: string;
    link: string;
    linkHint: string;
    copy: string;
    copied: string;
    rulesTitle: string;
    hoursNote: string;
    slotInterval: string;
    lastBeforeClose: string;
    window: string;
    minParty: string;
    minPartyHint: string;
    largeParty: string;
    largePartyHint: string;
    defaultDuration: string;
    defaultDurationHint: string;
    buffetDurationNote: string;
    /** `{min}` `{max}` */
    range: string;
    save: string;
    saved: string;
    saveFailed: string;
    closedDates: {
      title: string;
      hint: string;
      legend: string;
      /** `{count}` */
      count: string;
      empty: string;
      /** `{date}` */
      remove: string;
      note: string;
    };
  };
};

const ZH: ReservationMessages = {
  guest: {
    metaTitle: '订座 · {store}',
    title: '订座',
    party: '人数',
    partyValue: '{count} 位',
    minPartyNote: '本店在线订座 {count} 位起',
    date: '日期',
    time: '时间',
    calendar: '日历',
    today: '今天',
    tomorrow: '明天',
    thisSaturday: '本周六',
    thisSunday: '本周日',
    largePartyHint: '大桌请求同样可以提交，餐厅会联系您确认座位安排。',
    timeNote: '按餐厅当地时间。想订的时间不在列表里，请写在备注里。',
    pickDate: '选择日期',
    calendarLegend: '划线的日期不可在线订座',
    decrease: '减少',
    increase: '增加',
    done: '确定',
    contactTitle: '联系方式',
    name: '姓名',
    namePlaceholder: '例如 Maria Silva',
    phone: '电话',
    dialCode: '国家码',
    phonePlaceholder: '912 345 678',
    phoneHint: '请留可接电话 / WhatsApp 的号码，餐厅会通过它联系您',
    email: '邮箱',
    note: '备注（选填）',
    notePlaceholder: '如：有小孩、过敏、想坐包间、希望 20:15 到',
    noteTags: ['靠窗', '生日', '过敏', '儿童椅', '安静位置'],
    privacy: '您留下的姓名、电话和邮箱只用于餐厅联系您确认订座，90 天后自动删除。',
    summary: '{party} · {date} {time}',
    summaryEmpty: '请选择时间',
    submit: '提交订座请求',
    submitting: '提交中…',
    doneStatus: '等待餐厅确认',
    doneTitle: '已收到您的订座请求',
    doneBody: '餐厅会通过电话或 WhatsApp 联系您确认座位。',
    doneParty: '人数',
    doneTime: '时间',
    donePhone: '联系电话',
    again: '再提交一个请求',
    pausedTitle: '本店暂停在线订座，请致电餐厅',
    pausedBody: '电话和营业时间见上方。',
    errors: {
      slot: '这个时间已不可订，请换一个时间。',
      phoneLimit: '这个号码在当天的订座请求已达上限，请直接致电餐厅。',
      unavailable: '本店暂停在线订座，请致电餐厅。',
      rateLimited: '提交太频繁，请稍后再试。',
      generic: '提交失败，请稍后重试。',
      name: '请填写姓名',
      phone: '请填写有效的电话号码',
      email: '请填写有效的邮箱',
    },
  },
  staff: {
    title: '订座',
    subtitle: '客人通过订座链接发来的请求。联系客人后标记状态。',
    online: '在线订座',
    onlineOpen: '开放中',
    onlinePaused: '已暂停',
    pauseOnline: '暂停在线订座',
    resumeOnline: '恢复在线订座',
    pausedHint: '暂停后客人打开订座链接只看到电话和营业时间；店里照样可以接电话订座。',
    newSection: '待确认',
    empty: '暂无订座',
    loadFailed: '加载失败',
    retry: '重试',
    partySize: '{count} 位',
    status: { new: '待确认', confirmed: '已确认', declined: '已婉拒' },
    confirm: '接受订座并发邮件',
    decline: '拒绝订座并发邮件',
    reopen: '改回待确认',
    call: '拨号',
    whatsapp: 'WhatsApp',
    merchantNote: '商家备注',
    notePlaceholder: '例如：改到 20:00',
    saveNote: '保存备注',
    noteSaved: '备注已保存',
    guestNote: '客人备注',
    scrubbed: '客人信息已按 90 天规则删除',
    source: '来源 {source}',
    handledBy: '{name} · {time}',
    createdAt: '{time} 提交',
    actionFailed: '操作失败，请重试',
    bannerText: '有 {count} 条新订座待确认',
    bannerAction: '去处理',
    today: '今天',
    tomorrow: '明天',
    soundLabel: '新订座语音提醒',
    filterAll: '全部',
    filterNew: '待确认',
    filterConfirmed: '已接受',
    filterDeclined: '已拒绝',
    emailSent: '已发邮件',
    emailFailed: '邮件发送失败',
    emailErrors: {
      "email_not_configured": "订座已保存，但邮件服务尚未配置，请联系管理员。",
      "email_authentication_failed": "订座已保存，但邮件服务认证失败，请联系管理员。",
      "email_sender_forbidden": "订座已保存，但发件域名未获授权，请管理员检查发件地址与密钥。",
      "email_rate_limited": "订座已保存，但邮件发送过于频繁，请稍后重试。",
      "email_unavailable": "订座已保存，但暂时无法确认邮件发送结果，请稍后重试。",
      "email_rejected": "订座已保存，但邮件被发送服务拒绝，请联系管理员。"
},
    emailStatusSaveFailed: "邮件可能已发送，但发送状态保存失败。请刷新后核对，勿立即重复发送。",
    emailNotSendable: "当前订座无法发送邮件，请刷新后检查订座状态和邮箱。",
    resendEmail: '重新发送邮件',
    senderHint: '邮件由 OULIN 代发',
    missingLogoHint: '本店尚未上传 Logo，客人邮件将显示店名首字母徽标。',
    uploadLogoLink: '去上传 Logo',
    print: '打印',
    printDay: '打印当日 ({count})',
    printDayDateAria: '选择打印日期',
    printDaySummary: '共 {count} 组 · {guests} 位',
    printDayColTime: '时间',
    printDayColGuests: '人数',
    printDayColTable: '桌号',
    printDayColName: '客人',
    printDayColPhone: '电话',
    printDayColStatus: '状态',
    printDayColNote: '备注',
    printPopupBlocked: '无法打开打印窗口，请允许浏览器弹窗后重试',
    printedAt: '打印时间 {time}',
    assignedTablesLabel: '桌位',
    unassignedBadge: '未排桌',
    filterUnassigned: '未排桌',
    assignTables: '安排桌位',
    changeTables: '改桌',
    tabInbox: '预订列表',
    tabTimeline: '排桌时间轴',
    pickerTitle: '安排桌位',
    pickerSubtitle: '{when} · {party} 位 · 预计至 {end}',
    pickerSuggested: '推荐方案',
    pickerAllTables: '全部堂食桌',
    pickerNoTables: '尚未配置可用堂食桌，请先到「桌台管理」添加。',
    pickerUngrouped: '未分组',
    pickerSave: '保存桌位',
    pickerClear: '清空桌位',
    pickerCancel: '取消',
    pickerConflictLabel: '冲突：{time} · {party}位',
    pickerConflictError: '所选桌位刚被其他预订占用，请重新选择。',
    pickerDeclinedError: '已拒绝的预订不能排桌，请先改回待确认。',
    pickerCapacitySummary: '已选 {count} 桌 · 最多 {seats} 座（需 {party} 座）',
    pickerDurationOverride: '本次用餐时长（留空按默认）',
    pickerDurationAutoBuffet: 'Buffet 店：默认吃到时段结束',
    pickerDurationAutoDefault: '默认 {minutes} 分钟',
    pickerDurationMinutesSuffix: '分钟',
    timelineUnassigned: '当日待排桌',
    timelineNoHours: '这一天未配置营业时间，暂时无法画时间轴。',
    timelineEmptyDay: '当天没有预订。',
    timelinePrevDay: '前一天',
    timelineNextDay: '后一天',
    timelineTapToAssign: '点一笔待排订单，再点下方绿色空桌即可安排',
    timelineSeats: '{min}–{max}座',
    suggestionSingle: '单桌推荐',
    suggestionComboSameGroup: '同区拼桌',
    suggestionComboMixed: '跨区拼桌',
    suggestionWaste: '多 {waste} 座',
    suggestionExact: '刚刚好',
    acceptAndAssign: '接受并排桌',
    pickerNotConfirmedError: '请先接受预订后再安排桌位。',
    timelineRangeAll: '全天',
    timelineRangeLunch: '午市',
    timelineRangeDinner: '晚市',
    timelineBackToToday: '今天',
    timelineStatBookings: '{count} 笔',
    timelineStatGuests: '{count} 位',
    timelineStatUnassigned: '{count} 待排',
    timelineComboTag: '拼桌',
    timelineZoneTables: '{count} 桌',
    timelineAllAssigned: '当日已接受预订已全部排桌',
    timelineUpcomingDays: '有预订日期',
    timelineUnassignedAll: '待排桌（全部日期）',
    newReservation: '新增预订',
    createTitle: '手工录入预订',
    createSourceLabel: '来源',
    createSourcePhone: '电话预订',
    createSourceWalkIn: '到店预留',
    createDate: '日期',
    createTime: '时间',
    createParty: '人数',
    createName: '客人姓名',
    createNamePlaceholder: '例如：王先生',
    createPhone: '电话（选填）',
    createPhonePlaceholder: '912 345 678 或 +351...',
    createEmail: '邮箱（选填）',
    createSendEmail: '同时发送确认邮件',
    createNote: '备注（选填）',
    createNotePlaceholder: '例如：靠窗、生日、需要儿童椅',
    createTablesOptional: '直接排桌（选填，不选则进入待排桌）',
    createSubmit: '创建并接受',
    createConflictSavedToast: '预订已创建，但所选桌位刚被占用，请换桌再排。',
    createErrors: {
      date: '日期不能早于今天',
      slot: '请选择有效时间',
      party: '人数需在 1～99 之间',
      name: '请填写客人姓名',
      phone: '电话格式不正确（支持 9 位葡国号或 +国际码）',
      email: '邮箱格式不正确',
      generic: '创建失败，请重试',
    },
  },
  calendar: { prevMonth: '上个月', nextMonth: '下个月' },
  settings: {
    title: '订座',
    link: '本店订座链接',
    linkHint:
      '按投放平台复制对应链接（Google 商家资料、Instagram、Facebook），后台会标出来源。链接按当前打开后台的域名生成：店机门店请用店机公网域名打开后台再复制。',
    copy: '复制',
    copied: '已复制',
    rulesTitle: '订座时段',
    hoursNote: '时段按「基本资料」里的营业时间生成，按门店时区计算。',
    slotInterval: '时段间隔（分钟）',
    lastBeforeClose: '最后一档离打烊（分钟）',
    window: '可提前订座（天）',
    minParty: '最少起订人数',
    minPartyHint: '低于此人数的客人不能在线提交。',
    largeParty: '几人以上提示大桌',
    largePartyHint: '只提示，不拦截。',
    defaultDuration: '堂食默认用餐时长（分钟）',
    defaultDurationHint: '默认 180 分钟（3 小时），用于排桌时计算占桌时间。',
    buffetDurationNote: '当前为 Buffet 店：排桌默认吃到该时段结束，无需另外设置时长。',
    range: '{min}～{max}',
    save: '保存',
    saved: '已保存',
    saveFailed: '保存失败，请检查数值',
    closedDates: {
      title: '不接受在线订座的日期',
      hint: '点选日期即可关闭当天的在线订座，再点一次取消。改完请点「保存」。',
      legend: '红色划线为不接受在线订座；灰色为每周休息日或已过去的日期。',
      count: '已选 {count} 天',
      empty: '还没有选择日期',
      remove: '移除 {date}',
      note: '只关闭在线订座，不影响营业时间、堂食和外卖。当天已收到的订座会保留，请照常处理。',
    },
  },
};

const EN: ReservationMessages = {
  guest: {
    metaTitle: 'Book a table · {store}',
    title: 'Book a table',
    party: 'Guests',
    partyValue: '{count} guests',
    minPartyNote: 'Online reservations are for {count} guests or more',
    date: 'Date',
    time: 'Time',
    calendar: 'Calendar',
    today: 'Today',
    tomorrow: 'Tomorrow',
    thisSaturday: 'Saturday',
    thisSunday: 'Sunday',
    largePartyHint: 'Large groups can still send a request; the restaurant will contact you about seating.',
    timeNote: 'Restaurant local time. Time not listed? Write it in the note.',
    pickDate: 'Pick a date',
    calendarLegend: 'Crossed-out days cannot be booked online',
    decrease: 'Fewer',
    increase: 'More',
    done: 'Done',
    contactTitle: 'Your details',
    name: 'Name',
    namePlaceholder: 'e.g. Maria Silva',
    phone: 'Phone',
    dialCode: 'Country code',
    phonePlaceholder: '912 345 678',
    phoneHint: 'A number you answer by phone or WhatsApp; the restaurant uses it to reach you',
    email: 'Email',
    note: 'Note (optional)',
    notePlaceholder: 'e.g. kids, allergies, private room, arriving 20:15',
    noteTags: ['Window seat', 'Birthday', 'Allergies', 'High chair', 'Quiet table'],
    privacy:
      'Your name, phone and email are only used by the restaurant to confirm your table and are deleted after 90 days.',
    summary: '{party} · {date} {time}',
    summaryEmpty: 'Pick a time',
    submit: 'Send booking request',
    submitting: 'Sending…',
    doneStatus: 'Awaiting confirmation',
    doneTitle: 'Booking request received',
    doneBody: 'The restaurant will call or WhatsApp you to confirm your table.',
    doneParty: 'Guests',
    doneTime: 'Time',
    donePhone: 'Your phone',
    again: 'Send another request',
    pausedTitle: 'Online booking is paused — please call the restaurant',
    pausedBody: 'Phone and opening hours are above.',
    errors: {
      slot: 'That time can no longer be booked. Please pick another.',
      phoneLimit: 'This number has reached the request limit for that day. Please call the restaurant.',
      unavailable: 'Online booking is paused — please call the restaurant.',
      rateLimited: 'Too many attempts. Please try again later.',
      generic: 'Could not send. Please try again later.',
      name: 'Enter your name',
      phone: 'Enter a valid phone number',
      email: 'Please enter a valid email',
    },
  },
  staff: {
    title: 'Reservations',
    subtitle: 'Requests guests sent through your reservation link. Mark each one after you contact the guest.',
    online: 'Online reservations',
    onlineOpen: 'Open',
    onlinePaused: 'Paused',
    pauseOnline: 'Pause online reservations',
    resumeOnline: 'Resume online reservations',
    pausedHint: 'While paused, the reservation link only shows your phone and hours; phone bookings still work.',
    newSection: 'To confirm',
    empty: 'No reservations',
    loadFailed: 'Could not load',
    retry: 'Retry',
    partySize: '{count} guests',
    status: { new: 'To confirm', confirmed: 'Confirmed', declined: 'Declined' },
    confirm: 'Accept & send email',
    decline: 'Decline & send email',
    reopen: 'Back to “to confirm”',
    call: 'Call',
    whatsapp: 'WhatsApp',
    merchantNote: 'Your note',
    notePlaceholder: 'e.g. moved to 20:00',
    saveNote: 'Save note',
    noteSaved: 'Note saved',
    guestNote: 'Guest note',
    scrubbed: 'Guest details deleted after 90 days',
    source: 'Source {source}',
    handledBy: '{name} · {time}',
    createdAt: 'Sent {time}',
    actionFailed: 'Something went wrong. Please retry.',
    bannerText: '{count} new reservation(s) to confirm',
    bannerAction: 'Open',
    today: 'Today',
    tomorrow: 'Tomorrow',
    soundLabel: 'New reservation voice alert',
    filterAll: 'All',
    filterNew: 'To confirm',
    filterConfirmed: 'Accepted',
    filterDeclined: 'Declined',
    emailSent: 'Email sent',
    emailFailed: 'Email failed',
    emailErrors: {
      "email_not_configured": "Reservation saved, but email is not configured. Contact your administrator.",
      "email_authentication_failed": "Reservation saved, but email authentication failed. Contact your administrator.",
      "email_sender_forbidden": "Reservation saved, but the sender domain is not authorized. Ask your administrator to check the sender and API key.",
      "email_rate_limited": "Reservation saved, but email is rate limited. Please try again later.",
      "email_unavailable": "Reservation saved, but the email result could not be confirmed. Please try again later.",
      "email_rejected": "Reservation saved, but the email service rejected the message. Contact your administrator."
},
    emailStatusSaveFailed: "The email may have been sent, but its status could not be saved. Refresh and check before sending again.",
    emailNotSendable: "This reservation cannot be emailed. Refresh and check its status and email address.",
    resendEmail: 'Resend email',
    senderHint: 'Sent via OULIN',
    missingLogoHint: 'No store logo uploaded yet — guest emails will use a letter badge.',
    uploadLogoLink: 'Upload logo',
    print: 'Print',
    printDay: 'Print day ({count})',
    printDayDateAria: 'Select date to print',
    printDaySummary: '{count} bookings · {guests} guests',
    printDayColTime: 'Time',
    printDayColGuests: 'Guests',
    printDayColTable: 'Table',
    printDayColName: 'Guest',
    printDayColPhone: 'Phone',
    printDayColStatus: 'Status',
    printDayColNote: 'Notes',
    printPopupBlocked: 'Could not open the print window. Please allow pop-ups and try again.',
    printedAt: 'Printed {time}',
    assignedTablesLabel: 'Tables',
    unassignedBadge: 'No table',
    filterUnassigned: 'No table',
    assignTables: 'Assign table',
    changeTables: 'Change table',
    tabInbox: 'List',
    tabTimeline: 'Timeline',
    pickerTitle: 'Assign tables',
    pickerSubtitle: '{when} · {party} guests · until {end}',
    pickerSuggested: 'Suggested',
    pickerAllTables: 'All dining tables',
    pickerNoTables: 'No dining tables configured yet. Add them in Table settings first.',
    pickerUngrouped: 'Ungrouped',
    pickerSave: 'Save tables',
    pickerClear: 'Clear tables',
    pickerCancel: 'Cancel',
    pickerConflictLabel: 'Conflict: {time} · {party} guests',
    pickerConflictError: 'One or more selected tables were just assigned to another booking. Please pick again.',
    pickerDeclinedError: 'Declined bookings cannot be assigned tables. Reopen it first.',
    pickerCapacitySummary: '{count} selected · up to {seats} seats (need {party})',
    pickerDurationOverride: 'Duration override (leave blank for default)',
    pickerDurationAutoBuffet: 'Buffet store: held until period end',
    pickerDurationAutoDefault: 'Default {minutes} min',
    pickerDurationMinutesSuffix: 'min',
    timelineUnassigned: 'Unassigned today',
    timelineNoHours: 'No opening hours configured for this day.',
    timelineEmptyDay: 'No reservations for this day.',
    timelinePrevDay: 'Previous day',
    timelineNextDay: 'Next day',
    timelineTapToAssign: 'Select an unassigned booking, then tap an available table to assign.',
    timelineSeats: '{min}–{max} seats',
    suggestionSingle: 'Best table',
    suggestionComboSameGroup: 'Same zone combo',
    suggestionComboMixed: 'Combined tables',
    suggestionWaste: '+{waste} spare',
    suggestionExact: 'Exact fit',
    acceptAndAssign: 'Accept & assign',
    pickerNotConfirmedError: 'Accept the reservation before assigning tables.',
    timelineRangeAll: 'All day',
    timelineRangeLunch: 'Lunch',
    timelineRangeDinner: 'Dinner',
    timelineBackToToday: 'Today',
    timelineStatBookings: '{count} bookings',
    timelineStatGuests: '{count} guests',
    timelineStatUnassigned: '{count} unassigned',
    timelineComboTag: 'Combined',
    timelineZoneTables: '{count} tables',
    timelineAllAssigned: 'All confirmed bookings are seated',
    timelineUpcomingDays: 'Booked days',
    timelineUnassignedAll: 'Unassigned (all days)',
    newReservation: 'New booking',
    createTitle: 'Add reservation',
    createSourceLabel: 'Source',
    createSourcePhone: 'Phone booking',
    createSourceWalkIn: 'Walk-in hold',
    createDate: 'Date',
    createTime: 'Time',
    createParty: 'Guests',
    createName: 'Guest name',
    createNamePlaceholder: 'e.g. Maria Silva',
    createPhone: 'Phone (optional)',
    createPhonePlaceholder: '912 345 678 or +351...',
    createEmail: 'Email (optional)',
    createSendEmail: 'Send confirmation email',
    createNote: 'Note (optional)',
    createNotePlaceholder: 'e.g. window seat, birthday, high chair',
    createTablesOptional: 'Assign tables now (optional)',
    createSubmit: 'Create & confirm',
    createConflictSavedToast: 'Booking created, but the selected table was just taken. Please pick another.',
    createErrors: {
      date: 'Date cannot be in the past',
      slot: 'Enter a valid time',
      party: 'Guests must be 1–99',
      name: 'Enter the guest name',
      phone: 'Invalid phone (use 9-digit PT or +country code)',
      email: 'Invalid email address',
      generic: 'Could not create booking. Please retry.',
    },
  },
  calendar: { prevMonth: 'Previous month', nextMonth: 'Next month' },
  settings: {
    title: 'Reservations',
    link: 'Reservation link',
    linkHint:
      'Copy the link for each platform (Google Business Profile, Instagram, Facebook) so the dashboard can show where requests come from. Links use the domain this dashboard is open on — for on-prem stores open the dashboard on the store’s public domain first.',
    copy: 'Copy',
    copied: 'Copied',
    rulesTitle: 'Booking slots',
    hoursNote: 'Slots come from the opening hours in Profile, in the store time zone.',
    slotInterval: 'Slot interval (min)',
    lastBeforeClose: 'Last slot before closing (min)',
    window: 'Bookable days ahead',
    minParty: 'Minimum guests',
    minPartyHint: 'Smaller groups cannot book online.',
    largeParty: 'Large-group hint from',
    largePartyHint: 'Hint only, never blocks.',
    defaultDuration: 'Default dining duration (min)',
    defaultDurationHint: 'Default 180 min (3 hours), used to hold tables during scheduling.',
    buffetDurationNote: 'Buffet store: tables are held until the end of the meal period automatically.',
    range: '{min}–{max}',
    save: 'Save',
    saved: 'Saved',
    saveFailed: 'Could not save — check the values',
    closedDates: {
      title: 'Dates without online booking',
      hint: 'Tap a day to stop online booking on it, tap again to undo. Then press Save.',
      legend: 'Red crossed-out days take no online bookings; grey days are weekly closing days or in the past.',
      count: 'Selected dates: {count}',
      empty: 'No dates selected',
      remove: 'Remove {date}',
      note: 'Only online booking stops; opening hours, dine-in and takeaway are unchanged. Reservations already received for that day are kept — please handle them as usual.',
    },
  },
};

const PT: ReservationMessages = {
  guest: {
    metaTitle: 'Reservar mesa · {store}',
    title: 'Reservar mesa',
    party: 'Pessoas',
    partyValue: '{count} pessoas',
    minPartyNote: 'Reservas online a partir de {count} pessoas',
    date: 'Data',
    time: 'Hora',
    calendar: 'Calendário',
    today: 'Hoje',
    tomorrow: 'Amanhã',
    thisSaturday: 'Sábado',
    thisSunday: 'Domingo',
    largePartyHint: 'Grupos grandes também podem enviar o pedido; o restaurante contacta-o para combinar os lugares.',
    timeNote: 'Hora local do restaurante. A hora que quer não aparece? Escreva-a na nota.',
    pickDate: 'Escolher data',
    calendarLegend: 'Os dias riscados não aceitam reservas online',
    decrease: 'Menos',
    increase: 'Mais',
    done: 'Concluir',
    contactTitle: 'Os seus dados',
    name: 'Nome',
    namePlaceholder: 'ex.: Maria Silva',
    phone: 'Telefone',
    dialCode: 'Indicativo',
    phonePlaceholder: '912 345 678',
    phoneHint: 'Um número onde atende chamadas ou WhatsApp; o restaurante contacta-o por ele',
    email: 'Email',
    note: 'Nota (opcional)',
    notePlaceholder: 'ex.: crianças, alergias, sala privada, chegada às 20:15',
    noteTags: ['Junto à janela', 'Aniversário', 'Alergias', 'Cadeira de bebé', 'Mesa tranquila'],
    privacy:
      'O seu nome, telefone e email só servem para o restaurante confirmar a reserva e são apagados após 90 dias.',
    summary: '{party} · {date} {time}',
    summaryEmpty: 'Escolha uma hora',
    submit: 'Enviar pedido de reserva',
    submitting: 'A enviar…',
    doneStatus: 'A aguardar confirmação',
    doneTitle: 'Pedido de reserva recebido',
    doneBody: 'O restaurante vai ligar-lhe ou enviar WhatsApp para confirmar a mesa.',
    doneParty: 'Pessoas',
    doneTime: 'Hora',
    donePhone: 'O seu telefone',
    again: 'Enviar outro pedido',
    pausedTitle: 'Reservas online em pausa — ligue para o restaurante',
    pausedBody: 'O telefone e o horário estão acima.',
    errors: {
      slot: 'Essa hora já não está disponível. Escolha outra.',
      phoneLimit: 'Este número atingiu o limite de pedidos para esse dia. Ligue para o restaurante.',
      unavailable: 'Reservas online em pausa — ligue para o restaurante.',
      rateLimited: 'Demasiadas tentativas. Tente mais tarde.',
      generic: 'Não foi possível enviar. Tente mais tarde.',
      name: 'Indique o seu nome',
      phone: 'Indique um telefone válido',
      email: 'Introduza um email válido',
    },
  },
  staff: {
    title: 'Reservas',
    subtitle: 'Pedidos enviados pelo link de reserva. Marque cada um depois de contactar o cliente.',
    online: 'Reservas online',
    onlineOpen: 'Abertas',
    onlinePaused: 'Em pausa',
    pauseOnline: 'Pausar reservas online',
    resumeOnline: 'Retomar reservas online',
    pausedHint: 'Em pausa, o link mostra só o telefone e o horário; as reservas por telefone continuam.',
    newSection: 'Por confirmar',
    empty: 'Sem reservas',
    loadFailed: 'Falha ao carregar',
    retry: 'Tentar de novo',
    partySize: '{count} pessoas',
    status: { new: 'Por confirmar', confirmed: 'Confirmada', declined: 'Recusada' },
    confirm: 'Aceitar e enviar email',
    decline: 'Recusar e enviar email',
    reopen: 'Voltar a «por confirmar»',
    call: 'Ligar',
    whatsapp: 'WhatsApp',
    merchantNote: 'Nota sua',
    notePlaceholder: 'ex.: passou para as 20:00',
    saveNote: 'Guardar nota',
    noteSaved: 'Nota guardada',
    guestNote: 'Nota do cliente',
    scrubbed: 'Dados do cliente apagados após 90 dias',
    source: 'Origem {source}',
    handledBy: '{name} · {time}',
    createdAt: 'Enviado {time}',
    actionFailed: 'Algo correu mal. Tente de novo.',
    bannerText: '{count} reserva(s) nova(s) por confirmar',
    bannerAction: 'Ver',
    today: 'Hoje',
    tomorrow: 'Amanhã',
    soundLabel: 'Alerta de voz para novas reservas',
    filterAll: 'Todas',
    filterNew: 'Por confirmar',
    filterConfirmed: 'Aceites',
    filterDeclined: 'Recusadas',
    emailSent: 'Email enviado',
    emailFailed: 'Falha ao enviar email',
    emailErrors: {
      "email_not_configured": "Reserva guardada, mas o email não está configurado. Contacte o administrador.",
      "email_authentication_failed": "Reserva guardada, mas a autenticação do email falhou. Contacte o administrador.",
      "email_sender_forbidden": "Reserva guardada, mas o domínio do remetente não está autorizado. Peça ao administrador para verificar o remetente e a chave API.",
      "email_rate_limited": "Reserva guardada, mas o limite de envio foi atingido. Tente mais tarde.",
      "email_unavailable": "Reserva guardada, mas não foi possível confirmar o envio. Tente mais tarde.",
      "email_rejected": "Reserva guardada, mas o serviço rejeitou o email. Contacte o administrador."
},
    emailStatusSaveFailed: "O email pode ter sido enviado, mas não foi possível guardar o estado. Atualize e verifique antes de reenviar.",
    emailNotSendable: "Não é possível enviar email para esta reserva. Atualize e verifique o estado e o endereço de email.",
    resendEmail: 'Reenviar email',
    senderHint: 'Enviado por OULIN',
    missingLogoHint: 'A loja ainda não tem logo — os emails usarão a inicial do nome.',
    uploadLogoLink: 'Carregar logo',
    print: 'Imprimir',
    printDay: 'Imprimir dia ({count})',
    printDayDateAria: 'Selecionar data para imprimir',
    printDaySummary: '{count} reservas · {guests} pessoas',
    printDayColTime: 'Hora',
    printDayColGuests: 'Pessoas',
    printDayColTable: 'Mesa',
    printDayColName: 'Cliente',
    printDayColPhone: 'Telefone',
    printDayColStatus: 'Estado',
    printDayColNote: 'Notas',
    printPopupBlocked: 'Não foi possível abrir a janela de impressão. Permita pop-ups e tente novamente.',
    printedAt: 'Impresso {time}',
    assignedTablesLabel: 'Mesas',
    unassignedBadge: 'Sem mesa',
    filterUnassigned: 'Sem mesa',
    assignTables: 'Atribuir mesa',
    changeTables: 'Trocar mesa',
    tabInbox: 'Lista',
    tabTimeline: 'Linha do tempo',
    pickerTitle: 'Atribuir mesas',
    pickerSubtitle: '{when} · {party} pessoas · até {end}',
    pickerSuggested: 'Sugeridas',
    pickerAllTables: 'Todas as mesas de sala',
    pickerNoTables: 'Ainda não há mesas configuradas. Adicione-as nas definições de mesas.',
    pickerUngrouped: 'Sem grupo',
    pickerSave: 'Guardar mesas',
    pickerClear: 'Limpar mesas',
    pickerCancel: 'Cancelar',
    pickerConflictLabel: 'Conflito: {time} · {party} pessoas',
    pickerConflictError: 'As mesas selecionadas acabaram de ser atribuídas a outra reserva. Escolha novamente.',
    pickerDeclinedError: 'Reservas recusadas não podem ter mesas atribuídas. Reabra primeiro.',
    pickerCapacitySummary: '{count} mesa(s) · até {seats} lugares (precisa {party})',
    pickerDurationOverride: 'Duração desta reserva (vazio = padrão)',
    pickerDurationAutoBuffet: 'Buffet: reserva até ao fim do período',
    pickerDurationAutoDefault: 'Padrão {minutes} min',
    pickerDurationMinutesSuffix: 'min',
    timelineUnassigned: 'Por atribuir neste dia',
    timelineNoHours: 'Sem horário de funcionamento configurado para este dia.',
    timelineEmptyDay: 'Sem reservas neste dia.',
    timelinePrevDay: 'Dia anterior',
    timelineNextDay: 'Dia seguinte',
    timelineTapToAssign: 'Escolha uma reserva sem mesa e depois toque numa mesa livre.',
    timelineSeats: '{min}–{max} lugares',
    suggestionSingle: 'Mesa ideal',
    suggestionComboSameGroup: 'Juntar na zona',
    suggestionComboMixed: 'Juntar mesas',
    suggestionWaste: '+{waste} livres',
    suggestionExact: 'Exato',
    acceptAndAssign: 'Aceitar e atribuir',
    pickerNotConfirmedError: 'Aceite a reserva antes de atribuir mesas.',
    timelineRangeAll: 'Todo o dia',
    timelineRangeLunch: 'Almoço',
    timelineRangeDinner: 'Jantar',
    timelineBackToToday: 'Hoje',
    timelineStatBookings: '{count} reservas',
    timelineStatGuests: '{count} pessoas',
    timelineStatUnassigned: '{count} sem mesa',
    timelineComboTag: 'Juntas',
    timelineZoneTables: '{count} mesas',
    timelineAllAssigned: 'Todas as reservas aceites têm mesa',
    timelineUpcomingDays: 'Dias com reservas',
    timelineUnassignedAll: 'Por atribuir (todos os dias)',
    newReservation: 'Nova reserva',
    createTitle: 'Registar reserva',
    createSourceLabel: 'Origem',
    createSourcePhone: 'Por telefone',
    createSourceWalkIn: 'Presencial',
    createDate: 'Data',
    createTime: 'Hora',
    createParty: 'Pessoas',
    createName: 'Nome do cliente',
    createNamePlaceholder: 'ex.: Maria Silva',
    createPhone: 'Telefone (opcional)',
    createPhonePlaceholder: '912 345 678 ou +351...',
    createEmail: 'Email (opcional)',
    createSendEmail: 'Enviar email de confirmação',
    createNote: 'Nota (opcional)',
    createNotePlaceholder: 'ex.: janela, aniversário, cadeira de bebé',
    createTablesOptional: 'Atribuir mesa já (opcional)',
    createSubmit: 'Criar e confirmar',
    createConflictSavedToast: 'Reserva criada, mas a mesa escolhida ficou ocupada. Escolha outra mesa.',
    createErrors: {
      date: 'A data não pode ser anterior a hoje',
      slot: 'Indique uma hora válida',
      party: 'Pessoas entre 1 e 99',
      name: 'Indique o nome do cliente',
      phone: 'Telefone inválido (9 dígitos PT ou +indicativo)',
      email: 'Email inválido',
      generic: 'Não foi possível criar a reserva. Tente novamente.',
    },
  },
  calendar: { prevMonth: 'Mês anterior', nextMonth: 'Mês seguinte' },
  settings: {
    title: 'Reservas',
    link: 'Link de reservas',
    linkHint:
      'Copie o link de cada plataforma (Perfil da Empresa no Google, Instagram, Facebook) para identificar a origem dos pedidos no painel. Os links usam o domínio em que abriu o painel — nas lojas on-prem abra o painel no domínio público da loja antes de copiar.',
    copy: 'Copiar',
    copied: 'Copiado',
    rulesTitle: 'Horários de reserva',
    hoursNote: 'Os horários vêm do horário de funcionamento no Perfil, no fuso da loja.',
    slotInterval: 'Intervalo (min)',
    lastBeforeClose: 'Último horário antes de fechar (min)',
    window: 'Dias de antecedência',
    minParty: 'Mínimo de pessoas',
    minPartyHint: 'Grupos mais pequenos não podem reservar online.',
    largeParty: 'Aviso de grupo a partir de',
    largePartyHint: 'Só avisa, nunca bloqueia.',
    defaultDuration: 'Duração padrão da mesa (min)',
    defaultDurationHint: 'Padrão 180 min (3 horas), usado para bloquear mesas na agenda.',
    buffetDurationNote: 'Loja buffet: a mesa fica reservada até ao fim do período automaticamente.',
    range: '{min}–{max}',
    save: 'Guardar',
    saved: 'Guardado',
    saveFailed: 'Não foi possível guardar — verifique os valores',
    closedDates: {
      title: 'Datas sem reservas online',
      hint: 'Toque num dia para fechar as reservas online, toque de novo para anular. Depois prima Guardar.',
      legend: 'Dias a vermelho riscados não aceitam reservas online; a cinzento, dias de descanso semanal ou já passados.',
      count: 'Datas selecionadas: {count}',
      empty: 'Nenhuma data selecionada',
      remove: 'Remover {date}',
      note: 'Só as reservas online param; o horário, o serviço de sala e o takeaway não mudam. As reservas já recebidas para esse dia mantêm-se — trate-as normalmente.',
    },
  },
};

const BY_LANG: Record<ReservationGuestLocale, ReservationMessages> = { zh: ZH, en: EN, pt: PT };

export function getReservationMessages(lang: UILanguage): ReservationMessages {
  return lang === 'zh' || lang === 'pt' ? BY_LANG[lang] : BY_LANG.en;
}

/** WhatsApp prefill in the guest's language. `{name}` `{store}` `{party}` `{date}` `{time}`. */
export const RESERVATION_WHATSAPP_TEXT: Record<ReservationGuestLocale, string> = {
  zh: '您好 {name}，这里是 {store}。我们收到了您 {date} {time} {party} 位的订座请求。',
  en: 'Hi {name}, this is {store}. We received your table request for {party} on {date} at {time}.',
  pt: 'Olá {name}, fala o {store}. Recebemos o seu pedido de reserva para {party} pessoas em {date} às {time}.',
};
