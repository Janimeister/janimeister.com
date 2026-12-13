import { render, screen, act } from '../../test/test-utils';
import userEvent from '@testing-library/user-event';
import VideoArchive from '../VideoArchive';
import type { ChannelData } from '../../types';
import type { LoadChannelOptions } from '../../api/videos';

type Load = (options: Required<LoadChannelOptions>) => Promise<ChannelData>;

const data: ChannelData = {
  channelId: 'UC123',
  channelTitle: 'Janimeister',
  channelUrl: 'https://www.youtube.com/@janimeister',
  fetchedAt: '2024-06-01T10:00:00Z',
  videos: [
    {
      id: 'vid1',
      title: 'Radahn General of the Stars',
      url: 'https://www.youtube.com/watch?v=vid1',
      thumbnail: 'https://i.ytimg.com/vi/vid1/hqdefault.jpg',
      publishedAt: '2024-05-01T12:00:00Z',
    },
  ],
};

async function renderArchive(load: Load) {
  await act(async () => {
    render(<VideoArchive load={load} />);
  });
}

describe('VideoArchive', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    // React and the error boundary log caught errors; keep test output clean.
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('shows a loading skeleton while the feed is pending', async () => {
    await renderArchive(() => new Promise(() => {}));
    expect(screen.getByRole('status', { name: /summoning chronicles/i })).toBeInTheDocument();
  });

  it('renders the videos once the feed loads', async () => {
    await renderArchive(() => Promise.resolve(data));
    expect(await screen.findByText('Radahn General of the Stars')).toBeInTheDocument();
  });

  it('shows a contained error with a YouTube link when the feed fails', async () => {
    await renderArchive(() => Promise.reject(new Error('Feed HTTP 500')));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/archive could not be summoned/i);
    const link = screen.getByRole('link', { name: /watch on youtube/i });
    expect(link).toHaveAttribute('href', 'https://www.youtube.com/@janimeister/videos');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('retries the load when "Try again" is pressed', async () => {
    const load = jest
      .fn<Promise<ChannelData>, Parameters<Load>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(data);
    await renderArchive(load);

    const retry = await screen.findByRole('button', { name: /try again/i });
    // act() flushes the re-render React schedules once the new promise settles.
    await act(async () => {
      await userEvent.click(retry);
    });

    expect(await screen.findByText('Radahn General of the Stars')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shows the first feed at once and keeps the search when a newer feed replaces it', async () => {
    const newer: ChannelData = {
      ...data,
      videos: [
        ...data.videos,
        { ...data.videos[0], id: 'vid2', title: 'Radahn Consort Rematch' },
        { ...data.videos[0], id: 'vid3', title: 'Malenia Blade of Miquella' },
      ],
    };
    let finish!: (d: ChannelData) => void;
    let publish!: (d: ChannelData) => void;
    await renderArchive(({ onUpdate }) => {
      publish = onUpdate;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });

    act(() => publish(data));
    expect(await screen.findByText('Radahn General of the Stars')).toBeInTheDocument();

    await act(async () => {
      await userEvent.type(screen.getByPlaceholderText(/seek a fallen foe/i), 'radahn');
    });
    await act(async () => {
      publish(newer);
      finish(newer);
    });

    expect(screen.getByPlaceholderText(/seek a fallen foe/i)).toHaveValue('radahn');
    expect(await screen.findByText('Radahn Consort Rematch')).toBeInTheDocument();
    expect(screen.queryByText('Malenia Blade of Miquella')).not.toBeInTheDocument();
  });

  it('keeps the shown feed if a later refresh fails', async () => {
    let publish!: (d: ChannelData) => void;
    let fail!: (e: Error) => void;
    await renderArchive(({ onUpdate }) => {
      publish = onUpdate;
      return new Promise((_, reject) => {
        fail = reject;
      });
    });
    await act(async () => {
      publish(data);
      fail(new Error('live down'));
    });
    expect(screen.getByText('Radahn General of the Stars')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('cancels an abandoned attempt so its late response cannot overwrite a retry', async () => {
    const signals: AbortSignal[] = [];
    const publishers: Array<(d: ChannelData) => void> = [];
    let rejectFirst!: (e: Error) => void;
    const load = jest.fn<Promise<ChannelData>, Parameters<Load>>(({ signal, onUpdate }) => {
      signals.push(signal);
      publishers.push(onUpdate);
      if (signals.length === 1) {
        return new Promise((_, reject) => {
          rejectFirst = reject;
        });
      }
      return new Promise(() => {});
    });
    await renderArchive(load);
    await act(async () => rejectFirst(new Error('offline')));

    await act(async () => {
      await userEvent.click(await screen.findByRole('button', { name: /try again/i }));
    });
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    // A stale publish from the first attempt is ignored.
    act(() => publishers[0]({ ...data, videos: [{ ...data.videos[0], id: 'old', title: 'Stale entry' }] }));
    expect(screen.queryByText('Stale entry')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: /summoning chronicles/i })).toBeInTheDocument();

    act(() => publishers[1](data));
    expect(await screen.findByText('Radahn General of the Stars')).toBeInTheDocument();
  });

  it('aborts the request when unmounted', async () => {
    let signal!: AbortSignal;
    let result!: ReturnType<typeof render>;
    await act(async () => {
      result = render(
        <VideoArchive
          load={(options) => {
            signal = options.signal;
            return new Promise(() => {});
          }}
        />,
      );
    });
    result.unmount();
    expect(signal.aborted).toBe(true);
  });

  it('offers a page reload when the loaded archive fails to render', async () => {
    const broken = { ...data, videos: null } as unknown as ChannelData;
    await renderArchive(() => Promise.resolve(broken));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/archive could not be summoned/i);
    expect(screen.getByRole('button', { name: /reload page/i })).toBeInTheDocument();
  });
});
