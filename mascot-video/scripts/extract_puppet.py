import json
import math
import os
from collections import deque
from PIL import Image, ImageDraw, ImageFilter

SRC_PATH = "/Users/macbookpeerawit/.gemini/antigravity-cli/brain/360a6558-cf54-4fb0-9d1a-e8f5bb703dd6/.user_uploaded/uploaded_media_1798452264281.jpg"
OUT_DIR = "/Users/macbookpeerawit/Developer/Project/Alt Cha/mascot-video/public/puppet"
PREVIEW_PATH = "/Users/macbookpeerawit/.gemini/antigravity-cli/brain/360a6558-cf54-4fb0-9d1a-e8f5bb703dd6/scratch/puppet_parts_preview.png"

os.makedirs(OUT_DIR, exist_ok=True)


def color_dist(c1, c2):
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(c1, c2)))


def is_bg_yellow(rgb):
    # Background is warm golden yellow around (247, 197, 36). Blue outline has high B, low R.
    r, g, b = rgb
    return r > 185 and g > 140 and b < 115


def flood_fill_bg(im_rgb, seeds):
    w, h = im_rgb.size
    px = im_rgb.load()
    visited = [[False] * h for _ in range(w)]
    q = deque()
    for sx, sy in seeds:
        if 0 <= sx < w and 0 <= sy < h and not visited[sx][sy] and is_bg_yellow(px[sx, sy]):
            visited[sx][sy] = True
            q.append((sx, sy))
    while q:
        x, y = q.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[nx][ny]:
                if is_bg_yellow(px[nx, ny]):
                    visited[nx][ny] = True
                    q.append((nx, ny))
    return visited


def add_sticker_border(rgba_img, border_px=14):
    """Adds a smooth crisp white die-cut paper sticker border around non-transparent pixels."""
    w, h = rgba_img.size
    alpha = rgba_img.split()[3]
    # Dilate alpha using MaxFilter in multiple small passes for a round, smooth contour
    dilated = alpha
    steps = max(1, border_px // 3)
    for _ in range(steps):
        dilated = dilated.filter(ImageFilter.MaxFilter(7))
    # Smooth anti-aliased edge
    dilated = dilated.filter(ImageFilter.GaussianBlur(1.2))
    dilated = dilated.point(lambda p: 255 if p > 90 else int(p * 2.5))

    white_layer = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    white_layer.putalpha(dilated)
    return Image.alpha_composite(white_layer, rgba_img)


def apply_mask_and_export(base_rgba, mask_img, name, border_px=14):
    w, h = base_rgba.size
    part = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    # Multiply base alpha by mask
    base_a = base_rgba.split()[3]
    merged_a = Image.composite(base_a, Image.new("L", (w, h), 0), mask_img)
    part.paste(base_rgba, (0, 0))
    part.putalpha(merged_a)
    sticker = add_sticker_border(part, border_px=border_px)
    out_path = os.path.join(OUT_DIR, f"{name}.png")
    sticker.save(out_path)
    return sticker


def main():
    im_rgb = Image.open(SRC_PATH).convert("RGB")
    w, h = im_rgb.size

    # Seed all borders + enclosed background pockets (between right arm & torso, between legs)
    seeds = []
    for x in range(w):
        seeds.append((x, 0))
        seeds.append((x, h - 1))
    for y in range(h):
        seeds.append((0, y))
        seeds.append((w - 1, y))
    # Enclosed pocket between right arm & torso (~565, 680) and between legs (~450, 960)
    seeds.extend([(565, 680), (570, 695), (450, 960), (460, 980)])

    bg_mask = flood_fill_bg(im_rgb, seeds)

    # Build clean RGBA mascot
    mascot = im_rgb.convert("RGBA")
    mpx = mascot.load()
    for y in range(h):
        for x in range(w):
            if bg_mask[x][y]:
                mpx[x, y] = (0, 0, 0, 0)

    # Slight anti-alias cleanup on outer alpha
    alpha = mascot.split()[3]
    alpha = alpha.filter(ImageFilter.GaussianBlur(0.6))
    alpha = alpha.point(lambda p: 255 if p > 128 else 0)
    mascot.putalpha(alpha)

    # Save full sticker mascot as fallback/reference
    full_sticker = add_sticker_border(mascot, border_px=14)
    full_sticker.save(os.path.join(OUT_DIR, "full-mascot.png"))

    # --- 1. HEAD MASK (above the curved collar line, strictly excluding waving thumb on left) ---
    head_mask = Image.new("L", (w, h), 0)
    hd = ImageDraw.Draw(head_mask)
    hd.polygon([
        (240, 60),
        (730, 60),
        (730, 500),
        (535, 520),
        (495, 535),
        (435, 558),
        (378, 536),
        (335, 515),
        (278, 490),
        (268, 420),
        (240, 360),
    ], fill=255)
    head_smile = apply_mask_and_export(mascot, head_mask, "head-smile", border_px=13)

    # --- 2. HEAD TALKING (open happy laughing mouth painted cleanly on head) ---
    mascot_talk = mascot.copy()
    td = ImageDraw.Draw(mascot_talk)
    skin_color = (247, 198, 38, 255)
    blue_outline = (0, 68, 188, 255)
    mouth_dark = (140, 28, 44, 255)
    tongue_pink = (244, 96, 108, 255)
    # Cover existing smile line cleanly
    td.ellipse([362, 434, 468, 490], fill=skin_color)
    # Draw cute open D-shaped happy talking mouth
    td.chord([364, 426, 460, 496], start=0, end=180, fill=mouth_dark, outline=blue_outline, width=7)
    td.chord([382, 458, 444, 492], start=0, end=180, fill=tongue_pink)
    td.arc([364, 426, 460, 496], start=0, end=180, fill=blue_outline, width=7)
    td.line([(364, 461), (460, 461)], fill=blue_outline, width=7)
    head_talk = apply_mask_and_export(mascot_talk, head_mask, "head-talk", border_px=13)

    # --- 3. WAVING ARM (split into UPPER ARM + FOREARM/HAND for 2-joint puppet!) ---
    # Shoulder joint center: (314, 594)
    # Elbow joint center: (252, 636)
    forearm_mask = Image.new("L", (w, h), 0)
    fd = ImageDraw.Draw(forearm_mask)
    fd.polygon([
        (95, 435),
        (252, 435),
        (264, 535),
        (272, 588),
        (268, 648),
        (235, 685),
        (165, 678),
        (95, 560),
    ], fill=255)
    # Smooth rounded elbow cap
    fd.ellipse([220, 604, 282, 666], fill=255)
    forearm_hand = apply_mask_and_export(mascot, forearm_mask, "forearm-hand", border_px=13)

    # Upper Arm (smooth rounded capsule covering blue sleeve + upper arm, no sharp corners!)
    upper_arm_mask = Image.new("L", (w, h), 0)
    ud = ImageDraw.Draw(upper_arm_mask)
    # Thick rounded line from shoulder (314, 594) to elbow (252, 636) + sleeve coverage
    ud.line([(316, 586), (254, 634)], fill=255, width=76)
    ud.ellipse([280, 550, 348, 624], fill=255)  # rounded shoulder cap
    ud.ellipse([220, 602, 286, 666], fill=255)  # rounded elbow cap
    upper_arm = apply_mask_and_export(mascot, upper_arm_mask, "upper-arm", border_px=13)

    # --- 4. TORSO (shirt + shorts + legs + right arm, excluding head and waving arm) ---
    torso_mask = Image.new("L", (w, h), 0)
    trd = ImageDraw.Draw(torso_mask)
    trd.polygon([
        (320, 520),
        (378, 532),
        (435, 554),
        (495, 530),
        (560, 515),
        (720, 540),
        (720, 1140),
        (220, 1140),
        (220, 720),
        (306, 675),
        (312, 565),
    ], fill=255)
    trd.ellipse([290, 556, 350, 636], fill=255)
    torso = apply_mask_and_export(mascot, torso_mask, "torso", border_px=13)

    # Save puppet rig metadata (all coordinates in 864x1152 space)
    rig = {
        "width": w,
        "height": h,
        "pivots": {
            "head": {"x": 436, "y": 538},
            "shoulder": {"x": 318, "y": 594},
            "elbow": {"x": 252, "y": 636},
        },
    }
    with open(os.path.join(OUT_DIR, "rig.json"), "w") as f:
        json.dump(rig, f, indent=2)

    # Generate visual verification sheet on cutting-mat green
    sheet = Image.new("RGBA", (w * 2, h), (38, 128, 92, 255))
    # Left half: assembled puppet with pins
    assembled = Image.new("RGBA", (w, h), (38, 128, 92, 255))
    assembled = Image.alpha_composite(assembled, torso)
    assembled = Image.alpha_composite(assembled, upper_arm)
    assembled = Image.alpha_composite(assembled, forearm_hand)
    assembled = Image.alpha_composite(assembled, head_talk)
    # Draw brad pins at shoulder and elbow
    ad = ImageDraw.Draw(assembled)
    for px_, py_ in [(318, 594), (252, 636)]:
        ad.ellipse([px_ - 16, py_ - 16, px_ + 16, py_ + 16], fill=(215, 222, 230, 255), outline=(70, 80, 90, 255), width=4)
        ad.ellipse([px_ - 7, py_ - 9, px_ + 1, py_ - 1], fill=(255, 255, 255, 220))
    sheet.paste(assembled, (0, 0))

    # Right half: exploded parts view
    exploded = Image.new("RGBA", (w, h), (38, 128, 92, 255))
    exploded = Image.alpha_composite(exploded, torso)
    # Shift head up, upper arm left, forearm further left
    exploded.alpha_composite(head_smile, (0, -45))
    exploded.alpha_composite(upper_arm, (-55, 10))
    exploded.alpha_composite(forearm_hand, (-95, -25))
    sheet.paste(exploded, (w, 0))

    sheet.resize((w, h // 2), Image.LANCZOS).save(PREVIEW_PATH)
    print("Puppet parts extracted successfully!")


if __name__ == "__main__":
    main()
