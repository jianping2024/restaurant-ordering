export type StoreId = 'all' | 'pirata' | 'grande' | 'yummy';
export type ConcreteStoreId = Exclude<StoreId, 'all'>;
export type OrderingChannel = 'dine_in' | 'takeaway';
export type PaymentMethod = 'MULTIBANCO' | 'CASH' | 'MIXED';
export type RankingPeriod = 'month' | 'quarter' | 'year';

export interface ChainStoreMeta {
  id: ConcreteStoreId;
  name: string;
  city: string;
  syncStatus: 'synced' | 'delayed';
  lastSyncedLabel: string;
  todaySettled: number;
  todayUncollected: number;
}

export interface DailyStoreStat {
  storeId: ConcreteStoreId;
  businessDate: string; // YYYY-MM-DD
  revenue: number;
  dineInRevenue: number;
  takeawayRevenue: number;
  adultCount: number;
  childCount: number;
  sessionCount: number;
}

export interface TableSessionLine {
  nameZh: string;
  namePt: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface SyncedTableSession {
  id: string;
  storeId: ConcreteStoreId;
  storeName: string;
  businessDate: string;
  displayName: string;
  channel: OrderingChannel;
  openedAt: string; // HH:mm
  closedAt: string; // HH:mm
  adultCount: number;
  childCount: number;
  payableAmount: number;
  discountAmount: number;
  paymentMethod: PaymentMethod;
  paymentBreakdown: { method: 'MULTIBANCO' | 'CASH'; amount: number }[];
  operatorName: string;
  syncedAt: string;
  items: TableSessionLine[];
}

export interface DishRankingEntry {
  storeId: ConcreteStoreId;
  itemId: string;
  itemCode: string;
  nameZh: string;
  namePt: string;
  monthQty: number;
  monthAmount: number;
}

export const DEMO_TODAY = '2026-12-14';
export const DEMO_SEVEN_DAYS_AGO = '2026-12-08';
export const DEMO_MONTH_START = '2026-12-01';

export const CHAIN_STORES: ChainStoreMeta[] = [
  {
    id: 'pirata',
    name: 'Pirata',
    city: 'Lisboa',
    syncStatus: 'synced',
    lastSyncedLabel: '3 分钟前已同步',
    todaySettled: 2486.5,
    todayUncollected: 342.0,
  },
  {
    id: 'grande',
    name: 'Grande',
    city: 'Porto',
    syncStatus: 'synced',
    lastSyncedLabel: '6 分钟前已同步',
    todaySettled: 1964.0,
    todayUncollected: 188.5,
  },
  {
    id: 'yummy',
    name: 'Yummy',
    city: 'Almada',
    syncStatus: 'delayed',
    lastSyncedLabel: '24 分钟前 · 待补传 2 桌',
    todaySettled: 1412.8,
    todayUncollected: 96.0,
  },
];

const DATES_14 = [
  '2026-12-01',
  '2026-12-02',
  '2026-12-03',
  '2026-12-04',
  '2026-12-05',
  '2026-12-06',
  '2026-12-07',
  '2026-12-08',
  '2026-12-09',
  '2026-12-10',
  '2026-12-11',
  '2026-12-12',
  '2026-12-13',
  '2026-12-14',
];

const PIRATA_REV = [2120, 1980, 2240, 2390, 2910, 3260, 3110, 2180, 2290, 2410, 2680, 3190, 3340, 2486.5];
const GRANDE_REV = [1640, 1590, 1780, 1890, 2340, 2610, 2490, 1710, 1820, 1950, 2180, 2540, 2690, 1964.0];
const YUMMY_REV = [1180, 1210, 1290, 1360, 1690, 1880, 1790, 1260, 1340, 1420, 1590, 1840, 1920, 1412.8];

function buildDailyStats(): DailyStoreStat[] {
  const rows: DailyStoreStat[] = [];
  DATES_14.forEach((businessDate, i) => {
    const specs: { storeId: ConcreteStoreId; rev: number; takeawayRatio: number; avgTicket: number }[] = [
      { storeId: 'pirata', rev: PIRATA_REV[i], takeawayRatio: 0.14, avgTicket: 26.5 },
      { storeId: 'grande', rev: GRANDE_REV[i], takeawayRatio: 0.18, avgTicket: 24.8 },
      { storeId: 'yummy', rev: YUMMY_REV[i], takeawayRatio: 0.34, avgTicket: 21.6 },
    ];
    for (const s of specs) {
      const takeawayRevenue = Math.round(s.rev * s.takeawayRatio * 100) / 100;
      const dineInRevenue = Math.round((s.rev - takeawayRevenue) * 100) / 100;
      const totalGuests = Math.max(18, Math.round(s.rev / s.avgTicket));
      const childCount = Math.max(2, Math.round(totalGuests * 0.11));
      const adultCount = totalGuests - childCount;
      const sessionCount = Math.max(8, Math.round(totalGuests / 2.9));
      rows.push({
        storeId: s.storeId,
        businessDate,
        revenue: s.rev,
        dineInRevenue,
        takeawayRevenue,
        adultCount,
        childCount,
        sessionCount,
      });
    }
  });
  return rows;
}

export const DAILY_STORE_STATS: DailyStoreStat[] = buildDailyStats();

export const SYNCED_TABLE_SESSIONS: SyncedTableSession[] = [
  {
    id: 'ses-p-01',
    storeId: 'pirata',
    storeName: 'Pirata',
    businessDate: '2026-12-14',
    displayName: 'VIP-1',
    channel: 'dine_in',
    openedAt: '12:15',
    closedAt: '13:48',
    adultCount: 6,
    childCount: 2,
    payableAmount: 194.6,
    discountAmount: 10.0,
    paymentMethod: 'MIXED',
    paymentBreakdown: [
      { method: 'MULTIBANCO', amount: 140.0 },
      { method: 'CASH', amount: 54.6 },
    ],
    operatorName: 'Sofia',
    syncedAt: '13:51',
    items: [
      { nameZh: '午市海鲜自助（成人）', namePt: 'Buffet Almoço Adulto', qty: 6, unitPrice: 22.9, amount: 137.4 },
      { nameZh: '午市海鲜自助（儿童）', namePt: 'Buffet Almoço Criança', qty: 2, unitPrice: 12.5, amount: 25.0 },
      { nameZh: '招牌桑格利亚（扎）', namePt: 'Sangria da Casa (Jarro)', qty: 2, unitPrice: 14.5, amount: 29.0 },
      { nameZh: '鲜榨橙汁', namePt: 'Sumo de Laranja Natural', qty: 3, unitPrice: 4.4, amount: 13.2 },
    ],
  },
  {
    id: 'ses-p-02',
    storeId: 'pirata',
    storeName: 'Pirata',
    businessDate: '2026-12-14',
    displayName: 'A4',
    channel: 'dine_in',
    openedAt: '12:30',
    closedAt: '13:35',
    adultCount: 3,
    childCount: 0,
    payableAmount: 84.7,
    discountAmount: 0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 84.7 }],
    operatorName: 'Sofia',
    syncedAt: '13:40',
    items: [
      { nameZh: '午市海鲜自助（成人）', namePt: 'Buffet Almoço Adulto', qty: 3, unitPrice: 22.9, amount: 68.7 },
      { nameZh: '朝日生啤 500ml', namePt: 'Cerveja Asahi 500ml', qty: 2, unitPrice: 5.5, amount: 11.0 },
      { nameZh: '气泡水', namePt: 'Água com Gás', qty: 2, unitPrice: 2.5, amount: 5.0 },
    ],
  },
  {
    id: 'ses-g-01',
    storeId: 'grande',
    storeName: 'Grande',
    businessDate: '2026-12-14',
    displayName: 'B2',
    channel: 'dine_in',
    openedAt: '12:08',
    closedAt: '13:24',
    adultCount: 4,
    childCount: 1,
    payableAmount: 132.4,
    discountAmount: 0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 132.4 }],
    operatorName: 'Miguel',
    syncedAt: '13:30',
    items: [
      { nameZh: '铁板黑椒牛柳', namePt: 'Novilho na Chapa Pimenta Preta', qty: 2, unitPrice: 18.5, amount: 37.0 },
      { nameZh: '挪威三文鱼刺身（大）', namePt: 'Sashimi Salmão (Grande)', qty: 2, unitPrice: 21.0, amount: 42.0 },
      { nameZh: 'XO酱海鲜炒饭', namePt: 'Arroz Salteado Marisco XO', qty: 2, unitPrice: 14.2, amount: 28.4 },
      { nameZh: '葡式焦糖布丁', namePt: 'Pudim Flan Caseiro', qty: 3, unitPrice: 4.5, amount: 13.5 },
      { nameZh: '绿茶', namePt: 'Chá Verde', qty: 3, unitPrice: 3.83, amount: 11.5 },
    ],
  },
  {
    id: 'ses-y-01',
    storeId: 'yummy',
    storeName: 'Yummy',
    businessDate: '2026-12-14',
    displayName: '外卖 #108',
    channel: 'takeaway',
    openedAt: '12:42',
    closedAt: '12:56',
    adultCount: 2,
    childCount: 0,
    payableAmount: 48.8,
    discountAmount: 0,
    paymentMethod: 'CASH',
    paymentBreakdown: [{ method: 'CASH', amount: 48.8 }],
    operatorName: 'Ana',
    syncedAt: '13:02',
    items: [
      { nameZh: '特选寿司拼盘 24贯', namePt: 'Combinado Sushi Especial 24pç', qty: 1, unitPrice: 31.5, amount: 31.5 },
      { nameZh: '日式炸鸡唐扬', namePt: 'Frango Karaage', qty: 1, unitPrice: 9.8, amount: 9.8 },
      { nameZh: '味增汤', namePt: 'Sopa Miso', qty: 2, unitPrice: 3.75, amount: 7.5 },
    ],
  },
  {
    id: 'ses-p-03',
    storeId: 'pirata',
    storeName: 'Pirata',
    businessDate: '2026-12-14',
    displayName: 'A7',
    channel: 'dine_in',
    openedAt: '13:05',
    closedAt: '14:12',
    adultCount: 4,
    childCount: 0,
    payableAmount: 118.6,
    discountAmount: 0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 118.6 }],
    operatorName: 'Sofia',
    syncedAt: '14:18',
    items: [
      { nameZh: '午市海鲜自助（成人）', namePt: 'Buffet Almoço Adulto', qty: 4, unitPrice: 22.9, amount: 91.6 },
      { nameZh: '斗罗河干红（瓶）', namePt: 'Vinho Tinto Douro DOC', qty: 1, unitPrice: 22.0, amount: 22.0 },
      { nameZh: '浓缩咖啡', namePt: 'Café Expresso', qty: 4, unitPrice: 1.25, amount: 5.0 },
    ],
  },
  {
    id: 'ses-g-02',
    storeId: 'grande',
    storeName: 'Grande',
    businessDate: '2026-12-14',
    displayName: 'C1',
    channel: 'dine_in',
    openedAt: '13:12',
    closedAt: '14:25',
    adultCount: 2,
    childCount: 0,
    payableAmount: 61.5,
    discountAmount: 0,
    paymentMethod: 'CASH',
    paymentBreakdown: [{ method: 'CASH', amount: 61.5 }],
    operatorName: 'Miguel',
    syncedAt: '14:31',
    items: [
      { nameZh: '炙烤三文鱼握寿司', namePt: 'Nigiri Salmão Braseado', qty: 2, unitPrice: 11.5, amount: 23.0 },
      { nameZh: '天妇罗大虾拼盘', namePt: 'Tempura de Camarão', qty: 1, unitPrice: 16.5, amount: 16.5 },
      { nameZh: '铁板黑椒牛柳', namePt: 'Novilho na Chapa Pimenta Preta', qty: 1, unitPrice: 18.5, amount: 18.5 },
      { nameZh: '矿泉水', namePt: 'Água Mineral', qty: 1, unitPrice: 3.5, amount: 3.5 },
    ],
  },
  {
    id: 'ses-y-02',
    storeId: 'yummy',
    storeName: 'Yummy',
    businessDate: '2026-12-14',
    displayName: 'T-03',
    channel: 'dine_in',
    openedAt: '13:18',
    closedAt: '14:20',
    adultCount: 3,
    childCount: 1,
    payableAmount: 96.4,
    discountAmount: 5.0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 96.4 }],
    operatorName: 'Ana',
    syncedAt: '14:24',
    items: [
      { nameZh: '特选寿司拼盘 24贯', namePt: 'Combinado Sushi Especial 24pç', qty: 2, unitPrice: 31.5, amount: 63.0 },
      { nameZh: '招牌猪骨拉面', namePt: 'Ramen Tonkotsu', qty: 2, unitPrice: 14.2, amount: 28.4 },
      { nameZh: '日式煎饺 6只', namePt: 'Gyozas de Porco (6pç)', qty: 1, unitPrice: 10.0, amount: 10.0 },
    ],
  },
  {
    id: 'ses-p-04',
    storeId: 'pirata',
    storeName: 'Pirata',
    businessDate: '2026-12-14',
    displayName: '外卖 #214',
    channel: 'takeaway',
    openedAt: '13:40',
    closedAt: '13:52',
    adultCount: 2,
    childCount: 0,
    payableAmount: 42.0,
    discountAmount: 0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 42.0 }],
    operatorName: 'Sofia',
    syncedAt: '13:58',
    items: [
      { nameZh: 'XO酱海鲜炒饭', namePt: 'Arroz Salteado Marisco XO', qty: 2, unitPrice: 14.5, amount: 29.0 },
      { nameZh: '香酥春卷 6条', namePt: 'Crepes Primavera (6pç)', qty: 2, unitPrice: 6.5, amount: 13.0 },
    ],
  },
  {
    id: 'ses-g-03',
    storeId: 'grande',
    storeName: 'Grande',
    businessDate: '2026-12-14',
    displayName: 'B5',
    channel: 'dine_in',
    openedAt: '14:02',
    closedAt: '15:10',
    adultCount: 5,
    childCount: 1,
    payableAmount: 168.0,
    discountAmount: 0,
    paymentMethod: 'MIXED',
    paymentBreakdown: [
      { method: 'MULTIBANCO', amount: 100.0 },
      { method: 'CASH', amount: 68.0 },
    ],
    operatorName: 'Miguel',
    syncedAt: '15:16',
    items: [
      { nameZh: '挪威三文鱼刺身（大）', namePt: 'Sashimi Salmão (Grande)', qty: 3, unitPrice: 21.0, amount: 63.0 },
      { nameZh: '蒜蓉烤大虾', namePt: 'Camarão Grelhado ao Alho', qty: 3, unitPrice: 19.5, amount: 58.5 },
      { nameZh: '招牌桑格利亚（扎）', namePt: 'Sangria da Casa (Jarro)', qty: 2, unitPrice: 15.0, amount: 30.0 },
      { nameZh: '抹茶提拉米苏', namePt: 'Tiramisu de Matcha', qty: 3, unitPrice: 5.5, amount: 16.5 },
    ],
  },
  {
    id: 'ses-y-03',
    storeId: 'yummy',
    storeName: 'Yummy',
    businessDate: '2026-12-14',
    displayName: 'T-06',
    channel: 'dine_in',
    openedAt: '14:15',
    closedAt: '15:05',
    adultCount: 2,
    childCount: 0,
    payableAmount: 54.2,
    discountAmount: 0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 54.2 }],
    operatorName: 'Ana',
    syncedAt: '15:12',
    items: [
      { nameZh: '炙烤三文鱼握寿司', namePt: 'Nigiri Salmão Braseado', qty: 2, unitPrice: 11.5, amount: 23.0 },
      { nameZh: '芒果鲜虾卷', namePt: 'Uramaki Manga e Camarão', qty: 2, unitPrice: 12.6, amount: 25.2 },
      { nameZh: '乌龙茶', namePt: 'Chá Oolong', qty: 2, unitPrice: 3.0, amount: 6.0 },
    ],
  },
  {
    id: 'ses-p-05',
    storeId: 'pirata',
    storeName: 'Pirata',
    businessDate: '2026-12-13',
    displayName: 'VIP-2',
    channel: 'dine_in',
    openedAt: '19:45',
    closedAt: '21:40',
    adultCount: 8,
    childCount: 2,
    payableAmount: 298.4,
    discountAmount: 15.0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 298.4 }],
    operatorName: 'Tiago',
    syncedAt: '21:45',
    items: [
      { nameZh: '晚市海鲜自助（成人）', namePt: 'Buffet Jantar Adulto', qty: 8, unitPrice: 28.9, amount: 231.2 },
      { nameZh: '晚市海鲜自助（儿童）', namePt: 'Buffet Jantar Criança', qty: 2, unitPrice: 14.5, amount: 29.0 },
      { nameZh: '斗罗河干红（瓶）', namePt: 'Vinho Tinto Douro DOC', qty: 2, unitPrice: 22.0, amount: 44.0 },
      { nameZh: '鲜榨橙汁', namePt: 'Sumo de Laranja Natural', qty: 2, unitPrice: 4.6, amount: 9.2 },
    ],
  },
  {
    id: 'ses-g-04',
    storeId: 'grande',
    storeName: 'Grande',
    businessDate: '2026-12-13',
    displayName: 'A2',
    channel: 'dine_in',
    openedAt: '20:10',
    closedAt: '21:35',
    adultCount: 4,
    childCount: 0,
    payableAmount: 146.5,
    discountAmount: 0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 146.5 }],
    operatorName: 'Miguel',
    syncedAt: '21:40',
    items: [
      { nameZh: '蒜蓉烤大虾', namePt: 'Camarão Grelhado ao Alho', qty: 3, unitPrice: 19.5, amount: 58.5 },
      { nameZh: '铁板黑椒牛柳', namePt: 'Novilho na Chapa Pimenta Preta', qty: 2, unitPrice: 18.5, amount: 37.0 },
      { nameZh: '挪威三文鱼刺身（大）', namePt: 'Sashimi Salmão (Grande)', qty: 2, unitPrice: 21.0, amount: 42.0 },
      { nameZh: '气泡水', namePt: 'Água com Gás', qty: 3, unitPrice: 3.0, amount: 9.0 },
    ],
  },
  {
    id: 'ses-y-04',
    storeId: 'yummy',
    storeName: 'Yummy',
    businessDate: '2026-12-13',
    displayName: '外卖 #095',
    channel: 'takeaway',
    openedAt: '20:22',
    closedAt: '20:38',
    adultCount: 3,
    childCount: 0,
    payableAmount: 76.5,
    discountAmount: 0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 76.5 }],
    operatorName: 'Ana',
    syncedAt: '20:42',
    items: [
      { nameZh: '特选寿司拼盘 24贯', namePt: 'Combinado Sushi Especial 24pç', qty: 2, unitPrice: 31.5, amount: 63.0 },
      { nameZh: '日式炸鸡唐扬', namePt: 'Frango Karaage', qty: 1, unitPrice: 9.8, amount: 9.8 },
      { nameZh: '味增汤', namePt: 'Sopa Miso', qty: 1, unitPrice: 3.7, amount: 3.7 },
    ],
  },
  {
    id: 'ses-p-06',
    storeId: 'pirata',
    storeName: 'Pirata',
    businessDate: '2026-12-12',
    displayName: 'A1',
    channel: 'dine_in',
    openedAt: '19:30',
    closedAt: '21:05',
    adultCount: 4,
    childCount: 1,
    payableAmount: 158.1,
    discountAmount: 0,
    paymentMethod: 'CASH',
    paymentBreakdown: [{ method: 'CASH', amount: 158.1 }],
    operatorName: 'Tiago',
    syncedAt: '21:10',
    items: [
      { nameZh: '晚市海鲜自助（成人）', namePt: 'Buffet Jantar Adulto', qty: 4, unitPrice: 28.9, amount: 115.6 },
      { nameZh: '晚市海鲜自助（儿童）', namePt: 'Buffet Jantar Criança', qty: 1, unitPrice: 14.5, amount: 14.5 },
      { nameZh: '招牌桑格利亚（扎）', namePt: 'Sangria da Casa (Jarro)', qty: 1, unitPrice: 14.5, amount: 14.5 },
      { nameZh: '朝日生啤 500ml', namePt: 'Cerveja Asahi 500ml', qty: 2, unitPrice: 6.75, amount: 13.5 },
    ],
  },
  {
    id: 'ses-g-05',
    storeId: 'grande',
    storeName: 'Grande',
    businessDate: '2026-12-11',
    displayName: 'B8',
    channel: 'dine_in',
    openedAt: '20:00',
    closedAt: '21:45',
    adultCount: 6,
    childCount: 0,
    payableAmount: 214.0,
    discountAmount: 12.0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 214.0 }],
    operatorName: 'Miguel',
    syncedAt: '21:50',
    items: [
      { nameZh: '挪威三文鱼刺身（大）', namePt: 'Sashimi Salmão (Grande)', qty: 4, unitPrice: 21.0, amount: 84.0 },
      { nameZh: '铁板黑椒牛柳', namePt: 'Novilho na Chapa Pimenta Preta', qty: 4, unitPrice: 18.5, amount: 74.0 },
      { nameZh: 'XO酱海鲜炒饭', namePt: 'Arroz Salteado Marisco XO', qty: 3, unitPrice: 14.0, amount: 42.0 },
      { nameZh: '斗罗河干红（瓶）', namePt: 'Vinho Tinto Douro DOC', qty: 1, unitPrice: 26.0, amount: 26.0 },
    ],
  },
  {
    id: 'ses-y-05',
    storeId: 'yummy',
    storeName: 'Yummy',
    businessDate: '2026-12-10',
    displayName: 'T-01',
    channel: 'dine_in',
    openedAt: '19:20',
    closedAt: '20:30',
    adultCount: 2,
    childCount: 0,
    payableAmount: 64.0,
    discountAmount: 0,
    paymentMethod: 'MULTIBANCO',
    paymentBreakdown: [{ method: 'MULTIBANCO', amount: 64.0 }],
    operatorName: 'Ana',
    syncedAt: '20:35',
    items: [
      { nameZh: '特选寿司拼盘 24贯', namePt: 'Combinado Sushi Especial 24pç', qty: 1, unitPrice: 31.5, amount: 31.5 },
      { nameZh: '炙烤三文鱼握寿司', namePt: 'Nigiri Salmão Braseado', qty: 2, unitPrice: 11.5, amount: 23.0 },
      { nameZh: '日式煎饺 6只', namePt: 'Gyozas de Porco (6pç)', qty: 1, unitPrice: 9.5, amount: 9.5 },
    ],
  },
];

export const DISH_RANKING_ENTRIES: DishRankingEntry[] = [
  // Pirata
  { storeId: 'pirata', itemId: 'p-1', itemCode: 'S01', nameZh: '挪威三文鱼刺身', namePt: 'Sashimi de Salmão', monthQty: 612, monthAmount: 5202 },
  { storeId: 'pirata', itemId: 'p-2', itemCode: 'G04', nameZh: '蒜蓉烤大虾', namePt: 'Camarão Grelhado ao Alho', monthQty: 486, monthAmount: 4374 },
  { storeId: 'pirata', itemId: 'p-3', itemCode: 'S08', nameZh: '炙烤三文鱼握寿司', namePt: 'Nigiri Salmão Braseado', monthQty: 438, monthAmount: 3504 },
  { storeId: 'pirata', itemId: 'p-4', itemCode: 'D02', nameZh: '招牌桑格利亚（扎）', namePt: 'Sangria da Casa', monthQty: 264, monthAmount: 3828 },
  { storeId: 'pirata', itemId: 'p-5', itemCode: 'W03', nameZh: '铁板黑椒牛柳', namePt: 'Novilho na Chapa', monthQty: 218, monthAmount: 3488 },
  { storeId: 'pirata', itemId: 'p-6', itemCode: 'W11', nameZh: 'XO酱海鲜炒饭', namePt: 'Arroz Salteado Marisco', monthQty: 194, monthAmount: 2716 },
  { storeId: 'pirata', itemId: 'p-7', itemCode: 'A05', nameZh: '日式煎饺', namePt: 'Gyozas de Porco', monthQty: 176, monthAmount: 1408 },
  { storeId: 'pirata', itemId: 'p-8', itemCode: 'A02', nameZh: '天妇罗大虾', namePt: 'Tempura de Camarão', monthQty: 152, monthAmount: 2128 },
  // Grande
  { storeId: 'grande', itemId: 'g-1', itemCode: 'S01', nameZh: '挪威三文鱼刺身', namePt: 'Sashimi de Salmão', monthQty: 428, monthAmount: 4708 },
  { storeId: 'grande', itemId: 'g-2', itemCode: 'W03', nameZh: '铁板黑椒牛柳', namePt: 'Novilho na Chapa', monthQty: 392, monthAmount: 7252 },
  { storeId: 'grande', itemId: 'g-3', itemCode: 'G04', nameZh: '蒜蓉烤大虾', namePt: 'Camarão Grelhado ao Alho', monthQty: 318, monthAmount: 6201 },
  { storeId: 'grande', itemId: 'g-4', itemCode: 'W11', nameZh: 'XO酱海鲜炒饭', namePt: 'Arroz Salteado Marisco', monthQty: 284, monthAmount: 4032 },
  { storeId: 'grande', itemId: 'g-5', itemCode: 'A02', nameZh: '天妇罗大虾', namePt: 'Tempura de Camarão', monthQty: 221, monthAmount: 3646 },
  { storeId: 'grande', itemId: 'g-6', itemCode: 'D02', nameZh: '招牌桑格利亚（扎）', namePt: 'Sangria da Casa', monthQty: 198, monthAmount: 2970 },
  { storeId: 'grande', itemId: 'g-7', itemCode: 'T03', nameZh: '葡式焦糖布丁', namePt: 'Pudim Flan Caseiro', monthQty: 164, monthAmount: 738 },
  // Yummy
  { storeId: 'yummy', itemId: 'y-1', itemCode: 'C01', nameZh: '特选寿司拼盘 24贯', namePt: 'Combinado Sushi 24pç', monthQty: 364, monthAmount: 11466 },
  { storeId: 'yummy', itemId: 'y-2', itemCode: 'S08', nameZh: '炙烤三文鱼握寿司', namePt: 'Nigiri Salmão Braseado', monthQty: 342, monthAmount: 3933 },
  { storeId: 'yummy', itemId: 'y-3', itemCode: 'R01', nameZh: '招牌猪骨拉面', namePt: 'Ramen Tonkotsu', monthQty: 276, monthAmount: 3919 },
  { storeId: 'yummy', itemId: 'y-4', itemCode: 'S12', nameZh: '芒果鲜虾卷', namePt: 'Uramaki Manga Camarão', monthQty: 248, monthAmount: 3124 },
  { storeId: 'yummy', itemId: 'y-5', itemCode: 'A07', nameZh: '日式炸鸡唐扬', namePt: 'Frango Karaage', monthQty: 215, monthAmount: 2107 },
  { storeId: 'yummy', itemId: 'y-6', itemCode: 'A05', nameZh: '日式煎饺', namePt: 'Gyozas de Porco', monthQty: 189, monthAmount: 1795 },
  { storeId: 'yummy', itemId: 'y-7', itemCode: 'M01', nameZh: '味增汤', namePt: 'Sopa Miso', monthQty: 168, monthAmount: 630 },
];
