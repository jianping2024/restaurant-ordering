import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildGuestWelcomeBuffetCards,
  defaultGuestWelcomeConfig,
  normalizeGuestWelcomeConfig,
  resolveGuestWelcomeDisplayName,
  resolveGuestWelcomePosterUrl,
} from '@/lib/guest-welcome';
import type { Buffet, BuffetPriceRule, BuffetTimeSlot } from '@/types';

describe('guest-welcome config & live buffet pricing', () => {
  it('defaults to Portuguese template mode disabled until enabled', () => {
    const cfg = normalizeGuestWelcomeConfig({});
    assert.equal(cfg.enabled, false);
    assert.equal(cfg.mode, 'template');
    assert.equal(cfg.title.pt, 'BUFFET LIVRE');
    assert.equal(cfg.cta.pt, 'Começar a Pedir');
  });

  it('falls back poster URLs to pt when target language is missing', () => {
    const cfg = {
      ...defaultGuestWelcomeConfig(),
      poster_urls: {
        pt: 'https://cdn.example.com/poster-pt.jpg',
        en: null,
        zh: 'https://cdn.example.com/poster-zh.jpg',
      },
    };
    assert.equal(resolveGuestWelcomePosterUrl(cfg, 'zh'), 'https://cdn.example.com/poster-zh.jpg');
    assert.equal(resolveGuestWelcomePosterUrl(cfg, 'en'), 'https://cdn.example.com/poster-pt.jpg');
  });

  it('builds unified adult+child columns per slot and merges identical weekend+holiday rules', () => {
    const buffets: Buffet[] = [
      {
        id: 'b-classic',
        restaurant_id: 'r1',
        name: 'Buffet Clássico',
        is_active: true,
        description: null,
        min_guest_count: 0,
        created_at: '',
        updated_at: '',
      },
      {
        id: 'b-hidden',
        restaurant_id: 'r1',
        name: 'Hidden Buffet',
        is_active: true,
        description: null,
        min_guest_count: 0,
        created_at: '',
        updated_at: '',
      },
    ];

    const slots: BuffetTimeSlot[] = [
      {
        id: 's-lunch',
        restaurant_id: 'r1',
        name: 'Almoço',
        start_time: '12:00:00',
        end_time: '15:00:00',
        weekdays: [1, 2, 3, 4, 5],
        sort_order: 1,
        created_at: '',
      },
      {
        id: 's-dinner',
        restaurant_id: 'r1',
        name: 'Jantar',
        start_time: '19:00:00',
        end_time: '23:00:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        sort_order: 2,
        created_at: '',
      },
    ];

    const rules: BuffetPriceRule[] = [
      {
        id: 'r1',
        restaurant_id: 'r1',
        buffet_id: 'b-classic',
        time_slot_id: 's-lunch',
        calendar_kind: 'weekday',
        valid_from: '2026-01-01',
        valid_to: null,
        adult_price: 19.9,
        child_price: 11.9,
        adult_enabled: true,
        child_enabled: true,
        priority: 10,
        is_active: true,
        note: null,
        created_at: '',
      },
      {
        id: 'r2',
        restaurant_id: 'r1',
        buffet_id: 'b-classic',
        time_slot_id: 's-dinner',
        calendar_kind: 'weekend',
        valid_from: '2026-01-01',
        valid_to: null,
        adult_price: 29.9,
        child_price: 15.9,
        adult_enabled: true,
        child_enabled: true,
        priority: 10,
        is_active: true,
        note: null,
        created_at: '',
      },
      {
        id: 'r3',
        restaurant_id: 'r1',
        buffet_id: 'b-classic',
        time_slot_id: 's-dinner',
        calendar_kind: 'holiday',
        valid_from: '2026-01-01',
        valid_to: null,
        adult_price: 29.9,
        child_price: 15.9,
        adult_enabled: true,
        child_enabled: true,
        priority: 10,
        is_active: true,
        note: null,
        created_at: '',
      },
      {
        id: 'r4',
        restaurant_id: 'r1',
        buffet_id: 'b-hidden',
        time_slot_id: 's-lunch',
        calendar_kind: 'weekday',
        valid_from: '2026-01-01',
        valid_to: null,
        adult_price: 10,
        child_price: 5,
        adult_enabled: true,
        child_enabled: false,
        priority: 10,
        is_active: true,
        note: null,
        created_at: '',
      },
    ];

    const cards = buildGuestWelcomeBuffetCards({
      buffets,
      slots,
      rules,
      config: { hidden_buffet_ids: ['b-hidden'] },
      todayDate: '2026-12-13',
      currentSlotId: 's-dinner',
      currentCalendarKind: 'holiday',
    });

    assert.equal(cards.length, 1);
    assert.equal(cards[0].id, 'b-classic');
    assert.equal(cards[0].columns.length, 2);

    const [lunch, weekendHoliday] = cards[0].columns;
    assert.equal(lunch.calendar, 'weekday');
    assert.equal(lunch.icon, 'sun');
    assert.equal(lunch.adultPrice, 19.9);
    assert.equal(lunch.childPrice, 11.9);
    assert.equal(lunch.isNow, false);

    assert.equal(weekendHoliday.calendar, 'weekend_holiday');
    assert.equal(weekendHoliday.icon, 'fireworks');
    assert.equal(weekendHoliday.adultPrice, 29.9);
    assert.equal(weekendHoliday.childPrice, 15.9);
    assert.equal(weekendHoliday.isNow, true);
    assert.equal(weekendHoliday.isAllDay, false);
  });

  it('collapses identical-price weekend/holiday lunch and dinner slots into one all-day column', () => {
    const buffets: Buffet[] = [
      {
        id: 'b1',
        restaurant_id: 'r1',
        name: 'Buffet Livre',
        is_active: true,
        description: null,
        min_guest_count: 0,
        created_at: '',
        updated_at: '',
      },
    ];
    const slots: BuffetTimeSlot[] = [
      {
        id: 's-lunch',
        restaurant_id: 'r1',
        name: 'Almoço',
        start_time: '12:00:00',
        end_time: '15:00:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        sort_order: 1,
        created_at: '',
      },
      {
        id: 's-dinner',
        restaurant_id: 'r1',
        name: 'Jantar',
        start_time: '19:00:00',
        end_time: '23:00:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        sort_order: 2,
        created_at: '',
      },
    ];
    const mkRule = (
      id: string,
      slotId: string,
      cal: 'weekday' | 'weekend' | 'holiday',
      adult: number,
      child: number,
    ): BuffetPriceRule => ({
      id,
      restaurant_id: 'r1',
      buffet_id: 'b1',
      time_slot_id: slotId,
      calendar_kind: cal,
      valid_from: '2026-01-01',
      valid_to: null,
      adult_price: adult,
      child_price: child,
      adult_enabled: true,
      child_enabled: true,
      priority: 10,
      is_active: true,
      note: null,
      created_at: '',
    });

    const cards = buildGuestWelcomeBuffetCards({
      buffets,
      slots,
      rules: [
        mkRule('r1', 's-lunch', 'weekday', 14.95, 9.5),
        mkRule('r2', 's-dinner', 'weekday', 17.95, 10.0),
        mkRule('r3', 's-lunch', 'weekend', 19.95, 10.0),
        mkRule('r4', 's-lunch', 'holiday', 19.95, 10.0),
        mkRule('r5', 's-dinner', 'weekend', 19.95, 10.0),
        mkRule('r6', 's-dinner', 'holiday', 19.95, 10.0),
      ],
      config: { hidden_buffet_ids: [] },
      todayDate: '2026-12-13',
      currentSlotId: 's-lunch',
      currentCalendarKind: 'weekend',
    });

    assert.equal(cards.length, 1);
    assert.equal(cards[0].columns.length, 3);
    const allDay = cards[0].columns[2];
    assert.equal(allDay.calendar, 'weekend_holiday');
    assert.equal(allDay.isAllDay, true);
    assert.equal(allDay.isNow, true);
    assert.equal(allDay.adultPrice, 19.95);
    assert.equal(allDay.childPrice, 10.0);
  });

  it('resolves trilingual buffet and time-slot names with base name fallback', () => {
    const buffets: Buffet[] = [
      {
        id: 'b-nye',
        restaurant_id: 'r1',
        name: '元旦套餐',
        name_pt: 'Passagem do Ano',
        name_en: 'New Year Eve',
        name_zh: '元旦套餐',
        is_active: true,
        description: null,
        min_guest_count: 0,
        created_at: '',
        updated_at: '',
      },
    ];
    const slots: BuffetTimeSlot[] = [
      {
        id: 's-dinner',
        restaurant_id: 'r1',
        name: '晚餐',
        name_pt: 'Jantar',
        name_en: 'Dinner',
        name_zh: '晚餐',
        start_time: '18:00:00',
        end_time: '23:00:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        sort_order: 1,
        created_at: '',
      },
    ];
    const rules: BuffetPriceRule[] = [
      {
        id: 'rule-1',
        restaurant_id: 'r1',
        buffet_id: 'b-nye',
        time_slot_id: 's-dinner',
        calendar_kind: 'weekday',
        valid_from: '2026-01-01',
        valid_to: null,
        adult_price: 60,
        child_price: 30,
        adult_enabled: true,
        child_enabled: true,
        priority: 10,
        is_active: true,
        note: null,
        created_at: '',
      },
    ];

    const [card] = buildGuestWelcomeBuffetCards({
      buffets,
      slots,
      rules,
      config: { hidden_buffet_ids: [] },
      todayDate: '2026-12-31',
      currentSlotId: 's-dinner',
      currentCalendarKind: 'weekday',
    });

    assert.equal(resolveGuestWelcomeDisplayName(card.name, card.names, 'pt'), 'Passagem do Ano');
    assert.equal(resolveGuestWelcomeDisplayName(card.name, card.names, 'en'), 'New Year Eve');
    assert.equal(resolveGuestWelcomeDisplayName(card.name, card.names, 'zh'), '元旦套餐');

    const [col] = card.columns;
    assert.equal(resolveGuestWelcomeDisplayName(col.slotName, col.slotNames, 'pt'), 'Jantar');
    assert.equal(resolveGuestWelcomeDisplayName(col.slotName, col.slotNames, 'en'), 'Dinner');
    assert.equal(resolveGuestWelcomeDisplayName(col.slotName, col.slotNames, 'zh'), '晚餐');
  });
});
