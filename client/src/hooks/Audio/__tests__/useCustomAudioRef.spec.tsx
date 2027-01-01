import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import useCustomAudioRef from '../useCustomAudioRef';

const setIsPlaying = jest.fn();
const revokeObjectURL = jest.fn();
const originalRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

function AudioHost() {
  const { audioRef } = useCustomAudioRef({ setIsPlaying });
  return (
    <audio ref={audioRef} src="blob:synthetic-test-audio">
      <track kind="captions" />
    </audio>
  );
}

function mountAudio() {
  const { container } = render(<AudioHost />);
  const audio = container.querySelector('audio');
  if (!audio) {
    throw new Error('Audio element was not mounted');
  }
  const pause = jest.spyOn(audio, 'pause').mockImplementation(() => {});
  const state = (paused: boolean, currentTime: number) => {
    Object.defineProperty(audio, 'paused', { configurable: true, value: paused });
    Object.defineProperty(audio, 'currentTime', { configurable: true, value: currentTime });
  };
  const event = (type: string) => fireEvent(audio, new Event(type));
  return { audio, pause, state, event };
}

describe('useCustomAudioRef playback events', () => {
  beforeEach(() => {
    setIsPlaying.mockClear();
    revokeObjectURL.mockClear();
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });
  });

  afterEach(() => {
    cleanup();
    if (originalRevoke) {
      Object.defineProperty(URL, 'revokeObjectURL', originalRevoke);
    } else {
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });

  it.each([
    ['at the start', false, 0],
    ['while paused', true, 1.5],
  ] as const)('does not end playback on repeated timeupdate %s', (_label, paused, time) => {
    const { pause, state, event } = mountAudio();
    state(paused, time);
    event('play');
    if (paused) {
      event('pause');
    }

    event('timeupdate');
    event('timeupdate');

    expect(pause).not.toHaveBeenCalled();
    expect(setIsPlaying).not.toHaveBeenCalledWith(false);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('retains active stall detection and starts a fresh counter when playback starts again', () => {
    const { audio, pause, state, event } = mountAudio();
    state(false, 1.5);
    event('play');
    event('timeupdate');
    expect(pause).not.toHaveBeenCalled();
    event('timeupdate');
    expect(pause).toHaveBeenCalledTimes(1);
    expect(setIsPlaying).toHaveBeenLastCalledWith(false);
    expect(revokeObjectURL).toHaveBeenCalledWith(audio.src);

    pause.mockClear();
    revokeObjectURL.mockClear();
    event('play');
    event('timeupdate');

    expect(pause).not.toHaveBeenCalled();
    expect(setIsPlaying).toHaveBeenLastCalledWith(true);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('clears the counter and retains cleanup when the real ended event arrives', () => {
    const { audio, pause, state, event } = mountAudio();
    state(false, 2);
    event('play');
    event('timeupdate');
    event('ended');
    expect(setIsPlaying).toHaveBeenLastCalledWith(false);
    expect(revokeObjectURL).toHaveBeenCalledWith(audio.src);

    revokeObjectURL.mockClear();
    event('play');
    event('timeupdate');
    expect(pause).not.toHaveBeenCalled();
    expect(setIsPlaying).toHaveBeenLastCalledWith(true);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });
});
