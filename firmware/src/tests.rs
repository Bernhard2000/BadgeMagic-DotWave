use super::*;
use wchisp::constants::commands::*;

#[derive(Default)]
struct FakeUsb {
    commands: Vec<u8>,
    steps: Vec<(String, f64)>,
    marker: [u8; 4],
    board: [u8; 4],
    fault: Option<Fault>,
    writes: Vec<u8>,
    checked: usize,
    sectors: u32,
}

#[derive(Clone, Copy, PartialEq)]
enum Fault {
    WrongChip,
    ChangedId,
    OldLoader,
    ShortIdentity,
    InvalidUid,
    DeviceStatus,
    BadLength,
    UnexpectedOp,
    Empty,
    BadRead,
    BadBoardRead,
    Erase,
    Program,
    Config,
    Disconnect,
    Verify,
    Reboot,
}

impl Host for FakeUsb {
    fn exchange(&mut self, req: &[u8], timeout: u32) -> Result<Vec<u8>> {
        ensure!((3..=64).contains(&req.len()) && req[1] as usize + 3 == req.len());
        let op = req[0];
        self.commands.push(op);
        let is = |f| self.fault == Some(f);
        let data = match op {
            IDENTIFY => vec![if is(Fault::WrongChip) { 0x83 } else { 0x82 }, 0x16],
            READ_CONFIG if req[3] == 0x1f => {
                let mut payload = vec![0; 26];
                payload[0] = 0x1f;
                payload[14..18].copy_from_slice(&[
                    0,
                    2,
                    if is(Fault::OldLoader) { 3 } else { 4 },
                    0,
                ]);
                if is(Fault::ShortIdentity) {
                    payload.truncate(19);
                }
                if is(Fault::ChangedId) && self.commands.len() > 3 {
                    payload[18] = 1;
                    payload[24] = 1;
                }
                if is(Fault::InvalidUid) {
                    payload[24] = 1;
                }
                payload
            }
            READ_CONFIG if req[3] == 7 => vec![0; 14],
            DATA_READ => {
                let marker = req == [DATA_READ, 6, 0, 0, 0, 0, 0, 4, 0];
                ensure!(marker || req == [DATA_READ, 6, 0, 0, 3, 0, 0, 4, 0]);
                let mut p = vec![4, 0];
                if !is(Fault::BadRead) && (marker || !is(Fault::BadBoardRead)) {
                    p.extend(if marker { self.marker } else { self.board });
                }
                p
            }
            WRITE_CONFIG => vec![is(Fault::Config) as u8, 0],
            ERASE => {
                self.sectors = u32::from_le_bytes(req[3..7].try_into()?);
                ensure!(timeout >= 5000 && self.commands.contains(&WRITE_CONFIG));
                vec![is(Fault::Erase) as u8, 0]
            }
            ISP_KEY => vec![0x82],
            PROGRAM | VERIFY => {
                ensure!(self.sectors != 0 && req.len() >= 8);
                let address = u32::from_le_bytes(req[3..7].try_into()?) as usize;
                if op == PROGRAM {
                    if is(Fault::Disconnect) && address >= 1024 {
                        bail!("Simulated disconnect");
                    }
                    ensure!(address == self.writes.len());
                    self.writes.extend(&req[8..]);
                    vec![is(Fault::Program) as u8, 0]
                } else {
                    ensure!(
                        address == self.checked
                            && self.writes.get(address..address + req.len() - 8) == Some(&req[8..])
                    );
                    self.checked += req.len() - 8;
                    vec![is(Fault::Verify) as u8, 0]
                }
            }
            ISP_END => {
                ensure!(self.checked == self.writes.len() && self.checked > 0);
                if is(Fault::Reboot) {
                    bail!("Simulated restart");
                }
                vec![0, 0]
            }
            _ => bail!("Unexpected command"),
        };
        let mut reply = vec![op, 0, data.len() as u8, 0];
        reply.extend(data);
        match self.fault {
            Some(Fault::DeviceStatus) => reply[1] = 0xfe,
            Some(Fault::BadLength) => reply[2] += 1,
            Some(Fault::Empty) => reply.clear(),
            Some(Fault::UnexpectedOp) => reply[0] = 0,
            _ => (),
        }
        Ok(reply)
    }
    fn progress(&mut self, stage: &str, fraction: f64) {
        self.steps.push((stage.into(), fraction));
    }
}

fn install(usb: &mut FakeUsb, index: usize) -> Result<Value> {
    let image = &IMAGES[index];
    run(usb, 1, image.variant, image.sha)
}

#[test]
fn probes_read_only_the_marker_and_board_and_never_report_uid() {
    let base = |marker: &str| json!({"chip":"CH582","bootloader":"02.40","marker":marker});
    let board = |id: u8| {
        let mut result = base("B");
        result["board"] = json!(id);
        result
    };
    let wan = *b"WAN\0";
    for (marker, stored, expected) in [
        ([255; 4], [1, 0, 0, 0xaa], base("A")),
        (wan, [1, 0, 0, 0xaa], board(1)),
        (wan, [0x20, 0, 0, 0xaa], board(0x20)),
        // Nothing detected yet, or another layout.
        (wan, [255; 4], base("B")),
        (wan, [1, 0, 1, 0xaa], base("B")),
        ([42; 4], [1, 0, 0, 0xaa], base("unknown")),
    ] {
        let mut usb = FakeUsb {
            marker,
            board: stored,
            ..FakeUsb::default()
        };
        assert_eq!(run(&mut usb, 0, "", "").unwrap(), expected);
        let mut commands = vec![
            IDENTIFY,
            IDENTIFY,
            READ_CONFIG,
            IDENTIFY,
            READ_CONFIG,
            DATA_READ,
        ];
        if marker == wan {
            commands.push(DATA_READ);
        }
        assert_eq!(usb.commands, commands);
    }
}

#[test]
fn direct_install_rechecks_the_attached_board_before_any_write() {
    let mut usb = FakeUsb {
        marker: *b"WAN\0",
        board: [1, 0, 0, 0xaa],
        ..FakeUsb::default()
    };
    // A previous successful probe must not authorize a different badge.
    assert_eq!(run(&mut usb, 0, "", "").unwrap()["board"], 1);
    for id in [0, 2, 3, 0x10, 0x22, 0x55] {
        usb.commands.clear();
        usb.board = [id, 0, 0, 0xaa];
        let err = install(&mut usb, 0).unwrap_err();
        assert!(err.to_string().contains(&format!("0x{id:02x}")));
        assert!(usb.commands.ends_with(&[DATA_READ, DATA_READ]));
        assert!(usb
            .commands
            .iter()
            .all(|op| matches!(*op, IDENTIFY | READ_CONFIG | DATA_READ)));
    }
}

#[test]
fn malformed_build_b_board_record_cannot_authorize_install() {
    for board in [[0xff; 4], [1, 0, 0, 0], [1, 0, 1, 0xaa], [2, 1, 0, 0xaa]] {
        let mut usb = FakeUsb {
            marker: *b"WAN\0",
            board,
            ..FakeUsb::default()
        };
        assert!(install(&mut usb, 0)
            .unwrap_err()
            .to_string()
            .contains("board record"));
        assert!(usb.commands.ends_with(&[DATA_READ, DATA_READ]));
        assert!(usb
            .commands
            .iter()
            .all(|op| matches!(*op, IDENTIFY | READ_CONFIG | DATA_READ)));
    }
}

#[test]
fn failed_settings_read_stops_install_before_configuration() {
    for fault in [Fault::BadRead, Fault::BadBoardRead] {
        let mut usb = FakeUsb {
            marker: *b"WAN\0",
            fault: Some(fault),
            ..FakeUsb::default()
        };
        assert!(install(&mut usb, 0).is_err());
        assert_eq!(usb.commands.last(), Some(&DATA_READ));
        assert!(usb
            .commands
            .iter()
            .all(|op| matches!(*op, IDENTIFY | READ_CONFIG | DATA_READ)));
    }
}

#[test]
fn bad_image_or_action_never_reaches_usb() {
    let mut usb = FakeUsb::default();
    for (action, variant, sha) in [
        (0, "input", ""),
        (2, "", ""),
        (1, IMAGES[0].variant, IMAGES[1].sha),
        // A digest from another version must belong to the same board.
        (1, IMAGES[1].variant, IMAGES[7].sha),
        (1, "usb-c-gen2-2key-slotA", IMAGES[0].sha),
        (1, "", ""),
    ] {
        let response: Value =
            serde_json::from_str(&dispatch(&mut usb, action, variant, sha)).unwrap();
        assert!(response["error"].is_string());
    }
    assert!(usb.commands.is_empty());
    let bad = Image {
        bytes: b"wrong",
        ..IMAGES[0]
    };
    assert!(bad.checked().is_err());
}

#[test]
fn malformed_or_wrong_chip_stops_before_writing() {
    for fault in [
        Fault::WrongChip,
        Fault::ChangedId,
        Fault::ShortIdentity,
        Fault::InvalidUid,
        Fault::DeviceStatus,
        Fault::BadLength,
        Fault::UnexpectedOp,
        Fault::Empty,
        Fault::OldLoader,
    ] {
        let mut usb = FakeUsb {
            fault: Some(fault),
            ..FakeUsb::default()
        };
        assert!(install(&mut usb, 0).is_err());
        assert!(usb
            .commands
            .iter()
            .all(|op| matches!(*op, IDENTIFY | READ_CONFIG)));
    }
    let mut usb = FakeUsb {
        fault: Some(Fault::BadRead),
        ..FakeUsb::default()
    };
    assert!(run(&mut usb, 0, "", "").is_err());
}

#[test]
fn every_complete_image_programs_then_verifies_before_restart() {
    assert_eq!(IMAGES.len(), 14);
    for (index, image) in IMAGES.iter().enumerate() {
        let mut usb = FakeUsb {
            marker: match index {
                0 => [0xff; 4],
                1 => *b"WAN\0",
                _ => [0; 4],
            },
            board: [1, 0, 0, 0xaa],
            ..FakeUsb::default()
        };
        let reply = install(&mut usb, index).unwrap();
        assert_eq!(reply["verified"], true);
        assert_eq!(reply["rebooted"], true);
        assert_eq!(reply["variant"], image.variant);
        assert_eq!(reply["version"], image.version);
        assert_eq!(reply["bytes"], image.bytes.len());
        assert_eq!(usb.checked, image.bytes.len().next_multiple_of(SECTOR_SIZE));
        assert_eq!(usb.sectors as usize, usb.checked / SECTOR_SIZE + 1);
        assert_eq!(usb.commands.last(), Some(&ISP_END));
        let reads = if index == 1 { 2 } else { 1 };
        let first_write = usb
            .commands
            .iter()
            .position(|op| *op == WRITE_CONFIG)
            .unwrap();
        assert_eq!(
            usb.commands.iter().filter(|op| **op == DATA_READ).count(),
            reads
        );
        assert!(!usb.commands[first_write..].contains(&DATA_READ));
        if index == 1 {
            assert_eq!(reply["board"], 1);
        }
        assert!(usb.steps.windows(2).all(|p| p[0].1 <= p[1].1));
        assert!(usb.steps.len() <= 105 && usb.steps.len() > 85);
        assert_eq!(usb.steps.last().unwrap().1, 1.);
    }
}

#[test]
fn failures_stop_without_reset_or_retry() {
    for (fault, op) in [
        (Fault::Config, WRITE_CONFIG),
        (Fault::Erase, ERASE),
        (Fault::Program, PROGRAM),
        (Fault::Disconnect, PROGRAM),
        (Fault::Verify, VERIFY),
    ] {
        let mut usb = FakeUsb {
            fault: Some(fault),
            ..FakeUsb::default()
        };
        assert!(install(&mut usb, 0).is_err());
        assert_eq!(usb.commands.last(), Some(&op));
        assert!(!usb.commands.contains(&ISP_END));
        assert!(usb.steps.last().unwrap().1 < 1.);
    }
}

#[test]
fn reports_missing_reset_ack_separately() {
    let mut usb = FakeUsb {
        fault: Some(Fault::Reboot),
        ..FakeUsb::default()
    };
    let result = install(&mut usb, 5).unwrap();
    assert_eq!(result["verified"], true);
    assert_eq!(result["rebooted"], false);
    assert!(usb.checked >= IMAGES[5].bytes.len());
}
