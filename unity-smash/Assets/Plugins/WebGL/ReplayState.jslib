mergeInto(LibraryManager.library, {
  PublishSmashDrill: function(seconds, phase, smashes, x, y, z, gap, approach, departure, gripAngle, zoom, feedApex, feedSeconds, feedNetClearance, contactAcross, contactAlong, worstApproach) {
    var state = window.smashDrillState;
    if (!state) {
      state = window.smashDrillState = {};
      window.render_game_to_text = function() { return JSON.stringify(window.smashDrillState); };
    }
    state.secondsFromContact = seconds;
    state.phase = ["ready", "windup", "feed", "smash", "landed"][phase];
    state.smashes = smashes;
    state.shuttle = { across: x, forward: z, height: y };
    state.contactGapMeters = gap;
    state.minimumApproachClearanceMeters = approach;
    state.minimumDepartureClearanceMeters = departure;
    state.maxFollowThroughGripAngleDegrees = gripAngle;
    state.cameraZoom = zoom;
    state.feedApexMeters = feedApex;
    state.feedFlightSeconds = feedSeconds;
    state.feedNetClearanceMeters = feedNetClearance;
    state.contactOffset = { across: contactAcross, along: contactAlong };
    state.worstSpreadApproachClearanceMeters = worstApproach;
  }
});
