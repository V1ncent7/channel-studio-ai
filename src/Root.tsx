import React from "react";
import {Composition} from "remotion";
import type {CalculateMetadataFunction} from "remotion";
import exampleVideo from "./data/example-video.json";
import {getTotalFrames} from "./lib/video-plan";
import {VideoComposition} from "./Video";
import type {VideoPlan} from "./types";

const calculateVideoMetadata: CalculateMetadataFunction<VideoPlan> = ({props}) => {
  return {
    durationInFrames: getTotalFrames(props),
    fps: props.fps,
  };
};

export const RemotionRoot: React.FC = () => {
  const plan = exampleVideo as unknown as VideoPlan;

  return (
    <Composition
      id="Video"
      component={VideoComposition}
      width={1080}
      height={1920}
      fps={plan.fps}
      durationInFrames={getTotalFrames(plan)}
      defaultProps={plan}
      calculateMetadata={calculateVideoMetadata}
    />
  );
};
