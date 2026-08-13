import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuthStore } from "../state/auth";
import type { Board } from "../types";

export function BoardList() {
  const navigate = useNavigate();
  const { user, refreshToken, clear } = useAuthStore();
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTitle, setNewTitle] = useState("");

  useEffect(() => {
    api
      .listBoards()
      .then(({ boards }) => setBoards(boards))
      .finally(() => setLoading(false));
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const { board } = await api.createBoard(trimmed);
    setBoards((prev) => [board, ...prev]);
    setNewTitle("");
    navigate(`/boards/${board.id}`);
  }

  async function handleLogout() {
    if (refreshToken) await api.logout(refreshToken).catch(() => {});
    clear();
    navigate("/login");
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
        <h1 className="text-lg font-semibold text-slate-800">Your Boards</h1>
        <div className="flex items-center gap-3 text-sm text-slate-500">
          <span>{user?.email}</span>
          <button onClick={handleLogout} className="text-blue-600 hover:underline">
            Log out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl p-6">
        <form onSubmit={handleCreate} className="mb-6 flex gap-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="New board title"
            className="flex-1 rounded-md border border-slate-300 px-3 py-2"
          />
          <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 font-medium text-white">
            Create board
          </button>
        </form>

        {loading ? (
          <p className="text-slate-500">Loading…</p>
        ) : boards.length === 0 ? (
          <p className="text-slate-500">No boards yet. Create one above.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {boards.map((board) => (
              <li key={board.id}>
                <Link
                  to={`/boards/${board.id}`}
                  className="block rounded-lg border border-slate-200 bg-white p-4 shadow-sm hover:border-blue-300 hover:shadow"
                >
                  <span className="font-medium text-slate-800">{board.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
