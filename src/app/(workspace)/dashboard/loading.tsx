export default function Loading() {
  const bar = "animate-[pulse-soft_1.4s_ease-in-out_infinite] rounded-sm bg-sunken";
  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-10 sm:px-8" role="status">
      <span className="sr-only">Loading proposals</span>
      <div className={`h-8 w-40 ${bar}`} />
      <div className="mt-6 grid grid-cols-2 gap-6 border-y border-line py-5 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className={`h-16 ${bar}`} />)}
      </div>
      <div className="mt-8 space-y-3">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className={`h-14 ${bar}`} />)}</div>
    </div>
  );
}
