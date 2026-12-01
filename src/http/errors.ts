export interface ErrorExtra {
  reason?: string;
  fields?: Record<string, string>;
  details?: Record<string, unknown>;
}

/** 接口错误（计划 §4.2）。message 是给玩家看的中文说明。 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly extra: ErrorExtra = {},
  ) {
    super(message);
  }
  toBody(): { error: Record<string, unknown> } {
    return { error: { code: this.code, message: this.message, ...this.extra } };
  }
}

export const Errors = {
  badRequest: (msg = '请求格式不正确') => new ApiError(400, 'BAD_REQUEST', msg),
  unauthenticated: () => new ApiError(401, 'UNAUTHENTICATED', '请先登录'),
  sessionReplaced: () => new ApiError(401, 'SESSION_REPLACED', '账号已在别处登录，本页面已退出'),
  notFound: () => new ApiError(404, 'NOT_FOUND', '页面或接口不存在'),
  roomNotFound: () => new ApiError(404, 'ROOM_NOT_FOUND', '房间不存在或已关闭'),
  notInRoom: () => new ApiError(403, 'NOT_IN_ROOM', '你不在这个房间里'),
  gameNotActive: (msg = '对局不在进行中') => new ApiError(409, 'GAME_NOT_ACTIVE', msg),
  stale: () => new ApiError(409, 'STALE_STATE', '局面已变化，请重试'),
};
