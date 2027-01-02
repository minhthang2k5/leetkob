// RFC 9457 problem details, as the PA#2 contract defines them (docs/contract/publish.md §2).

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  code: string;
  errors?: { parameter?: string; pointer?: string; detail: string }[];
  /** From the Retry-After header of a 429 (contract B.5), in seconds. */
  retryAfter?: number;
}

export class ApiError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
    this.problem = problem;
  }

  get code(): string {
    return this.problem.code;
  }

  get status(): number {
    return this.problem.status;
  }
}

/** Builds a Problem from any failed response body, even one that is not problem details. */
export function toProblem(status: number, body: unknown, instance?: string): Problem {
  if (body && typeof body === 'object' && 'code' in body && 'type' in body) {
    const b = body as Partial<Problem>;
    return {
      type: String(b.type),
      title: String(b.title ?? 'Request failed'),
      status: typeof b.status === 'number' ? b.status : status,
      detail: b.detail,
      instance: b.instance ?? instance,
      code: String(b.code),
      errors: b.errors
    };
  }
  return {
    type: 'about:blank',
    title: 'Request failed',
    status,
    detail:
      status === 0 ? 'Không kết nối được máy chủ.' : `The server answered ${status}.`,
    instance,
    code: status === 0 ? 'NETWORK_ERROR' : 'UNEXPECTED_RESPONSE'
  };
}

/** What the person should read, in the interface's voice: what happened and what to do. */
export function describeProblem(err: unknown): string {
  if (!(err instanceof ApiError)) {
    return err instanceof Error ? err.message : 'Đã có lỗi xảy ra. Tải lại trang.';
  }
  switch (err.code) {
    case 'INVALID_CREDENTIALS':
      return 'Sai tên đăng nhập hoặc mật khẩu.';
    case 'UNAUTHORIZED':
      return 'Phiên đăng nhập đã hết. Đăng nhập lại.';
    case 'FORBIDDEN':
      return 'Bạn không có quyền với mục này (khác lớp, hoặc không đúng vai trò).';
    case 'LAB_NOT_FOUND':
      return 'Lab này không tồn tại hoặc đã bị xoá.';
    case 'CLASS_NOT_FOUND':
      return 'Lớp này không tồn tại.';
    case 'SUBMISSION_NOT_FOUND':
      return 'Không tìm thấy bài nộp này.';
    case 'VERDICT_NOT_FOUND':
      return 'Verdict này không còn nữa. Tải lại hàng đợi review.';
    case 'LAB_PUBLISHED':
      return 'Lab đã công bố điểm: không nộp thêm, không sửa review hay ràng buộc được nữa.';
    case 'RESULTS_NOT_PUBLISHED':
      return 'Điểm của lab này chưa được công bố. Khi trợ giảng công bố, điểm sẽ hiện ở đây.';
    case 'RATE_LIMITED':
      return `Hai lần nộp phải cách nhau 10 giây. Đợi thêm ${err.problem.retryAfter ?? 10} giây rồi nộp lại.`;
    case 'ROUTE_NOT_FOUND':
      return 'Máy chủ chưa có chức năng này. Kiểm tra backend đã cập nhật chưa.';
    case 'LAB_CLOSED':
      return 'Lab đã hết hạn nộp nên không nhận bài nữa.';
    case 'LAB_OPEN':
      return 'Lab còn nhận bài. Chờ hết hạn hoặc đóng nhận bài rồi mới công bố điểm được.';
    case 'SUBMISSIONS_PENDING':
      return 'Còn bài đang chấm. Đợi chấm xong rồi công bố điểm.';
    case 'REVIEWS_PENDING':
      return 'Còn verdict chưa được review. Review hết rồi mới công bố điểm được.';
    case 'INVALID_REQUEST': {
      const first = err.problem.errors?.[0];
      return first
        ? first.detail
        : (err.problem.detail ?? 'Kiểm tra lại các ô đang báo lỗi.');
    }
    // docs/contract/pa6-interfaces.md, section 2 (FAQ-01).
    case 'CLASS_CODE_EXISTS':
      return 'Mã lớp này đã được sử dụng. Chọn mã lớp khác.';
    case 'USER_NOT_FOUND':
      return 'Không tìm thấy tài khoản với tên đăng nhập này.';
    case 'USER_ROLE_MISMATCH':
      return 'Tài khoản này không đúng vai trò (TA hoặc Sinh viên) cho thao tác này.';
    // docs/contract/pa6-interfaces.md, section 5.
    case 'CONSTRAINT_NOT_FOUND':
      return 'Ràng buộc này không còn nữa. Tải lại trang.';
    case 'DEDUCTION_INCREASE':
      return 'Mức trừ chỉ được giảm, không được tăng khi lab đã mở.';
    case 'RECHECKS_PENDING':
      return 'Ràng buộc vừa thay đổi nên hệ thống đang soát lại. Đợi xong rồi thử lại.';
    // docs/contract/pa5-interfaces.md, sections 1–3.
    case 'APPEAL_WINDOW_CLOSED':
      return 'Đã quá 7 ngày kể từ lúc công bố điểm, không nhận khiếu nại nữa.';
    case 'APPEAL_EXISTS':
      return 'Khoản này đã được khiếu nại. Mỗi khoản trừ chỉ khiếu nại một lần.';
    case 'NOT_APPEALABLE':
      return 'Khoản này không còn trừ điểm bài được tính của bạn, nên không cần khiếu nại.';
    case 'APPEAL_NOT_FOUND':
      return 'Khiếu nại này không còn nữa. Tải lại trang.';
    case 'APPEAL_DECIDED':
      return 'Khiếu nại này vừa được xử lý ở nơi khác. Đã tải lại kết quả mới.';
    case 'SUBMISSION_NOT_COUNTED':
      return 'Bài này không phải bài được tính điểm của sinh viên, nên không sửa điểm được.';
    case 'NETWORK_ERROR':
      return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
    default:
      return err.problem.detail ?? err.problem.title;
  }
}
