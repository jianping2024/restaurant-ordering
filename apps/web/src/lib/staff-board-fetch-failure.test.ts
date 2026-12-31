import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEPENDENCY_UNAVAILABLE } from './dependency-unavailable';
import { classifyStaffBoardFetchFailure } from './staff-board-fetch-failure';

describe('classifyStaffBoardFetchFailure', () => {
  it('maps HTTP 401 to unauthorized', () => {
    assert.equal(classifyStaffBoardFetchFailure(401), 'unauthorized');
    assert.equal(classifyStaffBoardFetchFailure({ status: 401 }), 'unauthorized');
  });

  it('maps transport, timeout, 502/503/504, and dependency_unavailable to network', () => {
    assert.equal(classifyStaffBoardFetchFailure(502), 'network');
    assert.equal(classifyStaffBoardFetchFailure({ status: 503 }), 'network');
    assert.equal(classifyStaffBoardFetchFailure({ status: 504 }), 'network');
    assert.equal(classifyStaffBoardFetchFailure({ code: DEPENDENCY_UNAVAILABLE }), 'network');
    assert.equal(classifyStaffBoardFetchFailure(new Error(DEPENDENCY_UNAVAILABLE)), 'network');
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    assert.equal(classifyStaffBoardFetchFailure(abort), 'network');
    assert.equal(classifyStaffBoardFetchFailure(new TypeError('Failed to fetch')), 'network');
  });

  it('maps other 4xx/5xx and unknown errors to failed', () => {
    assert.equal(classifyStaffBoardFetchFailure({ status: 403 }), 'failed');
    assert.equal(classifyStaffBoardFetchFailure(403), 'failed');
    assert.equal(classifyStaffBoardFetchFailure({ status: 500 }), 'failed');
    assert.equal(classifyStaffBoardFetchFailure({ status: 429 }), 'failed');
    assert.equal(classifyStaffBoardFetchFailure(new Error('unexpected')), 'failed');
  });
});
