import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeProblem } from '../api';
import { useAuth, useMe } from '../auth/AuthContext';
import { Empty, PageHead } from '../components/ui';

/**
 * PA#6 section 2 (FAQ-01): classes and members management.
 * - Admin creates classes, assigns/removes TAs, and enrolls students.
 * - TA of the class views members and enrolls students by username.
 */
export function ClassesPage() {
  const me = useMe();
  const { refreshMe } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = me.user.role === 'ADMIN';

  const [selectedId, setSelectedId] = useState<string>(me.classes[0]?.id ?? '');
  const activeClassId = me.classes.some((c) => c.id === selectedId)
    ? selectedId
    : (me.classes[0]?.id ?? '');

  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [taUsername, setTaUsername] = useState('');
  const [studentUsername, setStudentUsername] = useState('');
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ['class-members', activeClassId],
    queryFn: () => api.getClassMembers(activeClassId),
    enabled: Boolean(activeClassId)
  });

  const invalidateMembers = (classId: string) =>
    queryClient.invalidateQueries({ queryKey: ['class-members', classId] });

  const createClassMut = useMutation({
    mutationFn: () => api.createClass({ code: newCode.trim(), name: newName.trim() }),
    onSuccess: async (created) => {
      setErrorMsg(null);
      setBanner(`Đã tạo lớp ${created.code} — ${created.name}.`);
      setNewCode('');
      setNewName('');
      await refreshMe();
      setSelectedId(created.id);
    },
    onError: (err) => {
      setBanner(null);
      setErrorMsg(describeProblem(err));
    }
  });

  const assignTaMut = useMutation({
    mutationFn: () => api.assignClassTa(activeClassId, taUsername.trim()),
    onSuccess: async (member) => {
      setErrorMsg(null);
      setBanner(`Đã gán trợ giảng ${member.name} (${member.username}).`);
      setTaUsername('');
      await invalidateMembers(activeClassId);
    },
    onError: (err) => {
      setBanner(null);
      setErrorMsg(describeProblem(err));
    }
  });

  const removeTaMut = useMutation({
    mutationFn: (userId: string) => api.removeClassTa(activeClassId, userId),
    onSuccess: async () => {
      setErrorMsg(null);
      setBanner('Đã gỡ trợ giảng khỏi lớp.');
      await invalidateMembers(activeClassId);
    },
    onError: (err) => {
      setBanner(null);
      setErrorMsg(describeProblem(err));
    }
  });

  const enrollStudentMut = useMutation({
    mutationFn: () => api.enrollClassStudent(activeClassId, studentUsername.trim()),
    onSuccess: async (member) => {
      setErrorMsg(null);
      setBanner(`Đã thêm sinh viên ${member.name} (${member.username}) vào lớp.`);
      setStudentUsername('');
      await invalidateMembers(activeClassId);
    },
    onError: (err) => {
      setBanner(null);
      setErrorMsg(describeProblem(err));
    }
  });

  const onCreateClass = (e: FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newName.trim()) return;
    createClassMut.mutate();
  };

  const onAssignTa = (e: FormEvent) => {
    e.preventDefault();
    if (!activeClassId || !taUsername.trim()) return;
    assignTaMut.mutate();
  };

  const onEnrollStudent = (e: FormEvent) => {
    e.preventDefault();
    if (!activeClassId || !studentUsername.trim()) return;
    enrollStudentMut.mutate();
  };

  return (
    <div className="page">
      <PageHead
        title="Lớp học & thành viên"
        sub={
          isAdmin
            ? 'Tạo lớp mới, phân công hoặc gỡ trợ giảng, và thêm sinh viên vào lớp.'
            : 'Xem danh sách trợ giảng và thêm sinh viên vào lớp bạn phụ trách.'
        }
      />

      {banner && (
        <p className="notice" role="status">
          {banner}
        </p>
      )}
      {errorMsg && (
        <p className="notice notice-danger" role="alert">
          {errorMsg}
        </p>
      )}

      {isAdmin && (
        <section className="panel" aria-labelledby="create-class-heading">
          <h2 id="create-class-heading">Tạo lớp mới</h2>
          <form onSubmit={onCreateClass} className="stack">
            <div className="field">
              <label htmlFor="class-code">Mã lớp</label>
              <input
                id="class-code"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="CSC13114-03"
                maxLength={32}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="class-name">Tên lớp</label>
              <input
                id="class-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Lập trình C++, lớp 03"
                maxLength={200}
                required
              />
            </div>
            <div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={createClassMut.isPending}
              >
                {createClassMut.isPending ? 'Đang tạo…' : 'Tạo lớp'}
              </button>
            </div>
          </form>
        </section>
      )}

      {me.classes.length === 0 ? (
        <Empty title="Chưa có lớp học nào">
          {isAdmin
            ? 'Tạo lớp mới ở biểu mẫu phía trên để bắt đầu.'
            : 'Liên hệ quản trị viên để được phân công vào lớp.'}
        </Empty>
      ) : (
        <section className="panel stack" aria-labelledby="class-members-heading">
          <div className="field">
            <label htmlFor="select-class">Chọn lớp</label>
            <select
              id="select-class"
              value={activeClassId}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setBanner(null);
                setErrorMsg(null);
              }}
            >
              {me.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>

          {membersQuery.isLoading && <p>Đang tải danh sách thành viên…</p>}
          {membersQuery.isError && (
            <p className="notice notice-danger">{describeProblem(membersQuery.error)}</p>
          )}

          {membersQuery.data && (
            <>
              <div>
                <h2 id="class-members-heading">
                  Trợ giảng ({membersQuery.data.tas.length})
                </h2>
                {membersQuery.data.tas.length === 0 ? (
                  <p className="muted">Chưa có trợ giảng nào được phân công.</p>
                ) : (
                  <ul className="stack">
                    {membersQuery.data.tas.map((ta) => (
                      <li key={ta.id} className="row-between">
                        <span>
                          <strong>{ta.name}</strong>{' '}
                          <span className="muted">({ta.username})</span>
                        </span>
                        {isAdmin && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            disabled={removeTaMut.isPending}
                            onClick={() => removeTaMut.mutate(ta.id)}
                          >
                            Gỡ khỏi lớp
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {isAdmin && (
                  <form onSubmit={onAssignTa} className="row-inline">
                    <input
                      aria-label="Tên đăng nhập trợ giảng"
                      value={taUsername}
                      onChange={(e) => setTaUsername(e.target.value)}
                      placeholder="username trợ giảng (vd: ta.a)"
                      maxLength={100}
                      required
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={assignTaMut.isPending}
                    >
                      Gán TA
                    </button>
                  </form>
                )}
              </div>

              <div>
                <h2>Sinh viên ({membersQuery.data.students.length})</h2>
                {membersQuery.data.students.length === 0 ? (
                  <p className="muted">Chưa có sinh viên nào trong lớp.</p>
                ) : (
                  <ul className="stack">
                    {membersQuery.data.students.map((st) => (
                      <li key={st.id}>
                        <strong>{st.name}</strong>{' '}
                        <span className="muted">({st.username})</span>
                      </li>
                    ))}
                  </ul>
                )}

                <form onSubmit={onEnrollStudent} className="row-inline">
                  <input
                    aria-label="Tên đăng nhập sinh viên"
                    value={studentUsername}
                    onChange={(e) => setStudentUsername(e.target.value)}
                    placeholder="username sinh viên (vd: sv.an)"
                    maxLength={100}
                    required
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={enrollStudentMut.isPending}
                  >
                    Thêm sinh viên
                  </button>
                </form>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
