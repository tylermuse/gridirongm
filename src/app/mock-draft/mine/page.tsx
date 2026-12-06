import type { Metadata } from 'next';
import { MyMocks } from '../_components/MyMocks';

export const metadata: Metadata = {
  title: 'My Mocks | BS Football',
  robots: { index: false, follow: false },
};

export default function MyMocksPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">My Mocks</h1>
      <p className="mt-1 mb-6 text-sm text-gray-500">Mock drafts you saved from the simulator, newest first.</p>
      <MyMocks />
    </div>
  );
}
